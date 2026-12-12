import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	booleanAttribute,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	ElementRef,
	inject,
	input,
	PLATFORM_ID,
} from '@angular/core';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';

import { ConsentTheme } from '../core/consent-theme';
import { resolveNoStyle } from '../core/no-style-scope';
import { optionalBooleanAttribute } from '../core/optional-boolean';
import { SURFACE_CLOSED } from '../core/surface-closed';
import { holdIdleDialogWarming, warmDialog } from '../core/warm-dialog';
import { ConsentSession, SESSION_LAYER } from './consent-session';

/**
 * What a {@link ConsentButton} does when clicked.
 */
export type ConsentButtonAction =
	| 'accept'
	| 'reject'
	| 'save'
	| 'customize'
	| 'dismiss';

/** The button's color: the theme's `buttonPrimary` or `buttonSecondary`. */
export type ConsentButtonVariant = 'primary' | 'neutral';

/** The button's fill. */
export type ConsentButtonMode = 'filled' | 'stroke' | 'lighter' | 'ghost';

export type ConsentButtonSize = 'medium' | 'small' | 'xsmall' | 'xxsmall';

/**
 * A `<button>` that records a consent choice through the policies session,
 * styled like the stock surfaces' buttons.
 *
 * @example
 * ```html
 * <button inth-consent-button action="accept" variant="primary">Accept all</button>
 * <button inth-consent-button action="customize">Customize</button>
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'(click)': 'run($event)',
		'(focus)': 'warm()',
		'(pointerenter)': 'warm()',
		'[attr.data-inth-control]': 'control() ?? null',
		'[attr.data-mode]': 'resolvedNoStyle() ? null : mode()',
		'[attr.data-size]': 'resolvedNoStyle() ? null : size()',
		'[attr.data-variant]': 'resolvedNoStyle() ? null : variant()',
		'[class]': 'className()',
		'[style]': 'style()',
		type: 'button',
	},
	selector: 'button[inth-consent-button]',
	template: '<ng-content />',
})
export class ConsentButton {
	readonly #surfaceClosed = inject(SURFACE_CLOSED, { optional: true });
	readonly #theme = inject(ConsentTheme);
	readonly #session = inject(ConsentSession);
	readonly #layer = inject(SESSION_LAYER);

	/** What the button does when clicked. */
	readonly action = input.required<ConsentButtonAction>();
	/** The button's color. */
	readonly variant = input<ConsentButtonVariant>('neutral');
	/** The button's fill. */
	readonly mode = input<ConsentButtonMode>('stroke');
	readonly size = input<ConsentButtonSize>('small');
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/**
	 * Run `action` on a click. `false` leaves the click to the caller's own
	 * `(click)` handler and binds no envelope control, as the consent gate's
	 * button does.
	 *
	 * @defaultValue true
	 */
	readonly performDefaultAction = input(true, { transform: booleanAttribute });

	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);

	readonly #resolved = computed(() => {
		const noStyle = this.resolvedNoStyle();
		return resolveStyles(
			this.variant() === 'primary' ? 'buttonPrimary' : 'buttonSecondary',
			this.#theme.theme(),
			{ baseClassName: noStyle ? undefined : buttonStyles.button, noStyle },
			noStyle
		);
	});

	/** @internal */
	protected readonly className = computed(
		() => this.#resolved().className ?? ''
	);

	/** @internal */
	protected readonly style = computed(
		() => toStyleAttributeValue(this.#resolved().style) ?? ''
	);

	/** The envelope control the action presses. @internal */
	protected readonly control = computed(() => {
		if (!this.performDefaultAction()) {
			return undefined;
		}
		const state = this.#session.state();
		const actions =
			this.#layer === 'first' ? state.banner?.footer : state.settings;
		const id = actions?.controls[this.action()];
		return id === SAVE_CONTROL ? undefined : id;
	});

	constructor() {
		const element = inject<ElementRef<Element>>(ElementRef).nativeElement;
		effect((onCleanup) => {
			const id = this.control();
			if (id !== undefined) {
				onCleanup(this.#session.bind(id, element));
			}
		});
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
		const destroyRef = inject(DestroyRef);
		afterNextRender(() => {
			if (this.action() === 'customize' && this.performDefaultAction()) {
				destroyRef.onDestroy(
					holdIdleDialogWarming(this.#theme.preloadDialog())
				);
			}
		});
	}

	/** @internal */
	protected warm(): void {
		if (this.action() === 'customize' && this.performDefaultAction()) {
			warmDialog();
		}
	}

	/** @internal */
	protected run(event: Event): void {
		if (event.defaultPrevented || !this.performDefaultAction()) {
			return;
		}
		const action = this.action();
		this.#session.act(action, this.#layer);
		if (action !== 'customize') {
			this.#surfaceClosed?.();
		}
	}
}
