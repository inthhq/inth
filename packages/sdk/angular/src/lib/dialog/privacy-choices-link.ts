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
import {
	resolveOptOutLink,
	resolvePrivacyChoicesLink,
} from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import { ConsentManager } from '../core/consent-manager';
import { ConsentTheme } from '../core/consent-theme';
import { holdIdleDialogWarming, warmDialog } from '../core/warm-dialog';
import { ConsentSession } from '../shared/consent-session';
import { OPT_OUT_ICON_SIZE, OptOutIcon } from '../shared/opt-out-icon';

/**
 * The "Your Privacy Choices" footer link: an unstyled button that opens
 * the preference dialog. It never records an opt-out on its own.
 *
 * Under an opt-out policy with the opt-out right it reads the title
 * resolved from `presentation.optOutLink` (or `variant`), with the
 * California Privacy Protection Agency opt-out icon beside both Privacy
 * Choices titles. It is also the way back into the dialog under an opt-in
 * policy, in the US or the EU: it reads "Your Privacy Choices" there, with
 * no opt-out icon, since no opt-out right is offered. The dialog returns
 * focus to it when its opener is gone.
 *
 * Renders nothing when no policy has resolved yet, under IAB, or when an
 * external consent source owns consent. Content between the tags replaces
 * the label.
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
	/** Contract 2: the rights come from the session's envelope (§4.2). */
	readonly #session = inject(ConsentSession, { optional: true });

	/**
	 * Override `presentation.optOutLink` for this link: `'privacy-choices'`,
	 * `'california-privacy-choices'` or `'do-not-sell'`.
	 */
	readonly variant = input<OptOutLinkVariant | undefined>(undefined);
	/** A class for the button. */
	readonly rootClass = input<string | undefined>(undefined);

	/** @internal */
	protected readonly link = computed((): PrivacyChoicesLinkState | null => {
		const presentation = this.#consent.presentation();
		const session = this.#session;
		if (session) {
			return this.#sessionLink(session, presentation?.optOutLink);
		}
		return resolvePrivacyChoicesLink(
			this.#consent.snapshot(),
			this.#consent.copy(),
			{ variant: this.variant() ?? presentation?.optOutLink }
		);
	});

	/**
	 * Contract 2: shown while the envelope has settings or a right. A right
	 * that asks for the CPPA icon (§4.6) makes it the opt-out link, with the
	 * variant's title; it still only opens the dialog, which lists the
	 * rights and exercises them through the envelope's right links.
	 */
	#sessionLink(
		session: ConsentSession,
		hostVariant: OptOutLinkVariant | undefined
	): PrivacyChoicesLinkState | null {
		const state = session.state();
		const rights = session.rightControls();
		if (state.settings === null && rights.length === 0) {
			return null;
		}
		// Every word is the pack's (`link.privacy-choices`, or the opt-out
		// right's title); the translations only pick the variant and icon.
		if (rights.some((control) => control.icon === OPT_OUT_ICON_KIND)) {
			const link = resolveOptOutLink(
				this.#consent.copy(),
				this.variant() ?? hostVariant
			);
			return {
				icon: link.variant === 'privacy-choices' ? link.icon : null,
				label: session.privacyChoicesLabel(link.variant),
				variant: link.variant,
			};
		}
		return {
			icon: null,
			label: session.privacyChoicesLabel('choices'),
			variant: 'choices',
		};
	}

	/** @internal */
	protected readonly rights = computed(() =>
		this.#consent.snapshot().policyRule.rights.join(' ')
	);

	/** Unset under `noStyle`, which leaves sizing to the host. @internal */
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

	/**
	 * Opens the dialog, unless a handler before it called `preventDefault()`.
	 *
	 * @internal
	 */
	protected open(event: Event): void {
		if (event.defaultPrevented) {
			return;
		}
		if (this.#session) {
			this.#session.openSettings();
			return;
		}
		this.#consent.setActiveUI('dialog');
	}

	/** @internal */
	protected warm(): void {
		warmDialog();
	}
}
