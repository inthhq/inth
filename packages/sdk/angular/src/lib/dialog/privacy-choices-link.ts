import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	input,
	PLATFORM_ID,
	viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import type {
	OptOutLinkVariant,
	PrivacyChoicesLinkState,
} from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { warnIgnoredPrivacyChoicesLinkProps } from '@inth/sdk/ui/utils/privacy-choices-link-warning';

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
	// Single-quoted template concatenation keeps icon and label adjacent without
	// formatter-injected whitespace between {{ link.label }} and <svg>.
	template:
		'@if (link(); as link) {' +
		'<button type="button" [attr.class]="rootClass() ?? null" data-testid="privacy-choices-link" (click)="open($event)" (focus)="warm()" (pointerenter)="warm()">' +
		'{{ link.label }}' +
		'@if (link.icon) {<svg inth-opt-out-icon [attr.class]="iconClass()" [attr.width]="iconSize()?.width ?? null" [attr.height]="iconSize()?.height ?? null"></svg>}' +
		'</button>' +
		'}' +
		'<span #projected hidden aria-hidden="true"><ng-content /></span>',
})
export class PrivacyChoicesLink {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #session = inject(ConsentSession);
	private readonly projected =
		viewChild<ElementRef<HTMLSpanElement>>('projected');

	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	readonly children = input<string | undefined>(undefined);
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	readonly variant = input<OptOutLinkVariant | undefined>(undefined);
	/** A class for the button. */
	readonly rootClass = input<string | undefined>(undefined);

	/** @internal */
	protected readonly link = computed((): PrivacyChoicesLinkState | null => {
		const state = this.#session.state();
		// Under IAB TCF the link reopens the IAB banner's preferences. An
		// external CMP owns its own link, so hasConsentUi() keeps it hidden.
		if (this.#consent.isIabActive() && this.#consent.hasConsentUi()) {
			return {
				icon: 'cppa-opt-out',
				label: state.slots['link.privacy-choices'],
				variant: 'choices',
			};
		}
		const rights = this.#session.rightControls();
		// Settings with nothing to show would not reopen the banner, so the
		// link would open nothing.
		const settingsHaveContent =
			(state.settings?.orderedActions.length ?? 0) > 0 ||
			state.rowViews.length > 0;
		if (!settingsHaveContent && state.rightEntries.length === 0) {
			return null;
		}
		const marked = rights.find((control) => control.icon === OPT_OUT_ICON_KIND);
		if (marked) {
			return {
				icon: 'cppa-opt-out',
				label:
					state.text.persistentLinkLabel(marked) ||
					state.slots['link.privacy-choices'],
				variant: 'privacy-choices',
			};
		}
		// The link carries the CPPA opt-out icon in every region.
		return {
			icon: 'cppa-opt-out',
			label: state.slots['link.privacy-choices'],
			variant: 'choices',
		};
	});

	/** @internal */
	protected readonly iconSize = computed(() =>
		this.#theme.noStyle() ? null : OPT_OUT_ICON_SIZE
	);

	/** @internal */
	protected readonly iconClass = computed(() =>
		this.#theme.noStyle() ? null : (legalLinkStyles.optOutIcon ?? null)
	);

	constructor() {
		let projectedDetected = false;
		effect(() => {
			if (this.#session.state().envelope === null) {
				return;
			}
			const hostSlot = this.projected()?.nativeElement;
			if (hostSlot) {
				const hasContent = [...hostSlot.childNodes].some(
					(node) =>
						node.nodeType === 1 ||
						(node.nodeType === 3 && (node.textContent ?? '').trim() !== '')
				);
				if (hasContent) {
					projectedDetected = true;
					hostSlot.replaceChildren();
				}
			}
			warnIgnoredPrivacyChoicesLinkProps({
				children: projectedDetected || this.children() !== undefined,
				variant: this.variant() !== undefined,
			});
		});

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
