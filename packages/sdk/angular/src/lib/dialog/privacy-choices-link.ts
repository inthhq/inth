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
	output,
	PLATFORM_ID,
} from '@angular/core';
import { showsOptOutIcon } from '@inth/sdk/surface-actions';
import type { PrivacyChoicesLinkState } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import {
	resolveSafeNoticeHref,
	rightExercised,
} from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import { ConsentManager } from '../core/consent-manager';
import {
	ConsentStyles,
	PRIVACY_CHOICES_LINK_SHEETS,
	SURFACE_SCOPES,
} from '../core/consent-styles';
import { ConsentTheme } from '../core/consent-theme';
import { holdIdleDialogWarming, warmDialog } from '../core/warm-dialog';
import { ConsentSession } from '../shared/consent-session';
import { OPT_OUT_ICON_SIZE, OptOutIcon } from '../shared/opt-out-icon';
import { PrivacyChoicesIcon } from '../shared/privacy-choices-icon';
import { SessionBinding } from '../shared/session-binding';

/** The choicemark's own size where no stylesheet sizes it. */
const PRIVACY_CHOICES_ICON_SIZE = 18;

/**
 * The "Your Privacy Choices" footer link: an unstyled button driven by the
 * policies session's envelope. When it shows a right's title, such as
 * California's "Do Not Sell or Share My Personal Information", a press
 * exercises that right as the persistent link does and shows its status.
 * Otherwise it opens the preference dialog.
 *
 * @example
 * ```html
 * <inth-privacy-choices-link />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[style.display]': "'contents'" },
	imports: [OptOutIcon, PrivacyChoicesIcon, SessionBinding],
	selector: 'inth-privacy-choices-link',
	// Single-quoted template concatenation keeps icon and label adjacent without
	// formatter-injected whitespace between {{ link.label }} and <svg>.
	// Choicemark leads the label. The California mark follows it.
	template:
		'@if (link(); as link) {' +
		'<button type="button" [attr.class]="rootClass() ?? null" data-testid="privacy-choices-link" (click)="open($event)" (focus)="warm()" (pointerenter)="warm()">' +
		'@if (!link.icon) {<svg inth-privacy-choices-icon data-testid="privacy-choices-icon" [attr.class]="choicesIconClass()" [attr.width]="choicesIconSize()" [attr.height]="choicesIconSize()"></svg>}' +
		'{{ link.label }}' +
		'@if (link.icon) {<svg inth-opt-out-icon [attr.class]="iconClass()" [attr.width]="iconSize()?.width ?? null" [attr.height]="iconSize()?.height ?? null"></svg>}' +
		'</button>' +
		'@if (status(); as status) {<output data-testid="privacy-choices-link-status">{{ status }}</output>}' +
		'}' +
		'@if (notice(); as notice) {<a [attr.class]="rootClass() ?? null" [attr.href]="noticeHref()" data-inth-carrier="noticeAtCollection" [attr.data-inth-control]="notice.id" [attr.data-testid]="noticeTestId()" [inthSessionBind]="notice.id" [inthSessionCarrier]="\'noticeAtCollection\'" [inthSessionLabel]="notice" [inthSessionLabelText]="noticeLabel()" (click)="pressNotice($event)"></a>}' +
		'@if (signal(); as signal) {<output [inthSessionBind]="signal.id" [inthSessionLabel]="signal" [attr.data-inth-control]="signal.id" data-testid="consent-control-signal-status"></output>}',
})
export class PrivacyChoicesLink {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);
	readonly #session = inject(ConsentSession);

	/** A class for the button. */
	readonly rootClass = input<string | undefined>(undefined);

	/**
	 * Fires on a click of the button, before the link acts. Call
	 * `$event.preventDefault()` to stop it.
	 */
	readonly linkClick = output<MouseEvent>();

	/** @internal */
	protected readonly link = computed((): PrivacyChoicesLinkState | null => {
		const state = this.#session.state();
		// Under IAB TCF the link reopens the IAB banner's preferences. An
		// external CMP owns its own link, so hasConsentUI() keeps it hidden.
		if (this.#consent.isIABActive() && this.#consent.hasConsentUI()) {
			return {
				icon: null,
				label:
					state.slots[
						this.#session.rightControls().length
							? 'link.privacy-choices'
							: 'settingsLink.label'
					],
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
		const label = this.#right()
			? state.text.persistentLinkLabel(this.#right() as SurfaceControl)
			: state.slots[
					this.#session.rightControls().length
						? 'link.privacy-choices'
						: 'settingsLink.label'
				];
		if (showsOptOutIcon(marked !== undefined, state.appearance)) {
			return { icon: 'cppa-opt-out', label, variant: 'privacy-choices' };
		}
		return { icon: null, label, variant: 'choices' };
	});

	/**
	 * The right whose title the link shows: the marked right, else the
	 * only persistent right, else the only right. A press exercises it, as
	 * the persistent link with the same title does. `null` when the link
	 * shows the policy's settings text.
	 */
	readonly #right = computed((): SurfaceControl | null => {
		if (this.#consent.isIABActive() && this.#consent.hasConsentUI()) {
			return null;
		}
		const state = this.#session.state();
		const rights = this.#session.rightControls();
		const persistentRights = state.persistent.rights;
		let primaryRight = rights.find(
			(control) => control.icon === OPT_OUT_ICON_KIND
		);
		if (primaryRight === undefined) {
			if (persistentRights.length === 1) {
				[primaryRight] = persistentRights;
			} else if (persistentRights.length === 0 && rights.length === 1) {
				[primaryRight] = rights;
			}
		}
		return primaryRight && state.text.persistentLinkLabel(primaryRight) !== ''
			? primaryRight
			: null;
	});

	/** @internal */
	protected readonly status = computed(() => {
		const right = this.#right();
		return right && rightExercised(right)
			? ` ${this.#session.state().exercisedText}`
			: null;
	});

	/** @internal */
	protected readonly notice = computed(
		() => this.#session.state().persistent.noticeAtCollection ?? null
	);

	/**
	 * The notice link's label: a slot the pack sent empty reads as the
	 * notice's title, as the first paint reads it.
	 *
	 * @internal
	 */
	protected readonly noticeLabel = computed(() => {
		const notice = this.notice();
		return notice
			? this.#session.state().text.persistentLinkLabelOf(notice)
			: null;
	});

	/** @internal */
	protected readonly noticeHref = computed(() =>
		resolveSafeNoticeHref(
			this.#session.state().noticeHref,
			this.#consent.legalLinks()?.privacyPolicy?.href
		)
	);

	/** @internal */
	protected readonly noticeTestId = computed(() => {
		const notice = this.notice();
		return notice ? `consent-control-${notice.id}` : null;
	});

	/** @internal */
	protected readonly signal = computed(
		() => this.#session.state().persistent.signalStatus ?? null
	);

	/** @internal */
	protected readonly iconSize = computed(() =>
		this.#theme.noStyle() ? null : OPT_OUT_ICON_SIZE
	);

	/** @internal */
	protected readonly iconClass = computed(() =>
		this.#theme.noStyle() ? null : (legalLinkStyles.optOutIcon ?? null)
	);

	/** @internal */
	protected readonly choicesIconSize = computed(() =>
		this.#theme.noStyle() ? null : PRIVACY_CHOICES_ICON_SIZE
	);

	/** @internal */
	protected readonly choicesIconClass = computed(() =>
		this.#theme.noStyle() ? null : (legalLinkStyles.privacyChoicesIcon ?? null)
	);

	constructor() {
		// The legal-link rules line each icon up with the label. Only the
		// widget, the dialog and the IAB banner load them, so a footer link on
		// a page with none of those adds them itself, into <head>, under the
		// provider's CSP nonce.
		effect(() => {
			if (this.link()) {
				this.#styles.ensure(
					PRIVACY_CHOICES_LINK_SHEETS,
					this.#theme.noStyle(),
					SURFACE_SCOPES.privacyChoicesLink
				);
			}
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
	protected open(event: MouseEvent): void {
		this.linkClick.emit(event);
		if (event.defaultPrevented) {
			return;
		}
		const right = this.#right();
		if (right) {
			this.#session.pressPersistentRight(right.id);
			return;
		}
		this.#session.openSettings();
	}

	/** @internal */
	protected pressNotice(event: Event): void {
		const notice = this.notice();
		if (event.defaultPrevented || !notice) {
			return;
		}
		void this.#session.press(notice.id, { source: 'widget' });
	}

	/** @internal */
	protected warm(): void {
		warmDialog();
	}
}
