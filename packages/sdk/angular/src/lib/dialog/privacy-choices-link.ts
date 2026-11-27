import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	inject,
	input,
	PLATFORM_ID,
} from '@angular/core';
import type {
	OptOutLinkVariant,
	PrivacyChoicesLinkState,
} from '@inth/sdk/surface-state';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import { ConsentManager } from '../core/consent-manager';
import { ConsentTheme } from '../core/consent-theme';
import { holdIdleDialogWarming, warmDialog } from '../core/warm-dialog';
import { ConsentSession } from '../shared/consent-session';
import { OPT_OUT_ICON_SIZE, OptOutIcon } from '../shared/opt-out-icon';

/**
 * The "Your Privacy Choices" footer link: an unstyled button that opens
 * the preference dialog. Driven by the policies session's envelope.
 *
 * @example
 * ```html
 * <inth-privacy-choices-link />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [OptOutIcon],
	selector: 'inth-privacy-choices-link',
	template: `@if (link(); as link) {
		<button
			type="button"
			[attr.class]="rootClass() ?? null"
			data-testid="privacy-choices-link"
			[attr.data-inth-rights]="rights()"
			[attr.data-opt-out-variant]="
				link.variant === 'choices' ? null : link.variant
			"
			(click)="open($event)"
			(focus)="warm()"
			(pointerenter)="warm()"
		>
			@if (link.icon) {
				<svg
					inth-opt-out-icon
					[attr.class]="iconClass()"
					[attr.width]="iconSize()?.width ?? null"
					[attr.height]="iconSize()?.height ?? null"
				></svg>
			}
			<ng-content>{{ link.label }}</ng-content>
		</button>
	}`,
})
export class PrivacyChoicesLink {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #session = inject(ConsentSession);

	/**
	 * Override `presentation.optOutLink` for this link: `'privacy-choices'`,
	 * `'california-privacy-choices'` or `'do-not-sell'`.
	 */
	readonly variant = input<OptOutLinkVariant | undefined>(undefined);
	/** A class for the button. */
	readonly rootClass = input<string | undefined>(undefined);

	/** @internal */
	protected readonly link = computed((): PrivacyChoicesLinkState | null => {
		if (this.#consent.isIabActive()) {
			return null;
		}
		const state = this.#session.state();
		const rights = this.#session.rightControls();
		if (state.settings === null && rights.length === 0) {
			return null;
		}
		const hostVariant = this.#consent.presentation()?.optOutLink;
		if (rights.some((control) => control.icon === OPT_OUT_ICON_KIND)) {
			const resolved = resolveOptOutLink(
				this.#consent.copy(),
				this.variant() ?? hostVariant
			);
			return {
				icon: resolved.variant === 'privacy-choices' ? resolved.icon : null,
				label: this.#session.privacyChoicesLabel(resolved.variant),
				variant: resolved.variant,
			};
		}
		return {
			icon: null,
			label: this.#session.privacyChoicesLabel('choices'),
			variant: 'choices',
		};
	});

	/** @internal */
	protected readonly rights = computed(() =>
		this.#session
			.rightControls()
			.flatMap((c) => c.rights ?? [])
			.join(' ')
	);

	/** @internal */
	protected readonly iconSize = computed(() =>
		this.#theme.noStyle() ? null : OPT_OUT_ICON_SIZE
	);

	/** @internal */
	protected readonly iconClass = computed(() =>
		this.#theme.noStyle() ? null : (legalLinkStyles.optOutIcon ?? null)
	);

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
		const destroyRef = inject(DestroyRef);
		afterNextRender(() => {
			destroyRef.onDestroy(holdIdleDialogWarming(this.#theme.preloadDialog()));
		});
	}

	/** @internal */
	protected open(event: Event): void {
		if (event.defaultPrevented) {
			return;
		}
		this.#session.openSettings();
	}

	/** @internal */
	protected warm(): void {
		warmDialog();
	}
}
