import { computed, inject, Injectable, isDevMode } from '@angular/core';
import type { Signal } from '@angular/core';
import type {
	ActiveUI,
	OptOutResult,
	ResolvedConsentPresentation,
	SaveUISource,
} from '@inth/sdk/engine';
import { resolveConsentPresentation } from '@inth/sdk/surface-state';

import { ConsentSession } from '../shared/consent-session';
import { ConsentManager } from './consent-manager';

let warnedPerformAction = false;

/** A surface's resolved presentation, and whether it is open. */
export interface HeadlessConsentSurfaceState extends ResolvedConsentPresentation {
	isVisible: boolean;
}

/** An action a headless surface performs. */
export type HeadlessConsentAction =
	| 'accept'
	| 'reject'
	| 'customize'
	| 'dismiss'
	| 'save';

/**
 * The state and actions a custom banner or dialog needs, with the policy's
 * presentation already resolved.
 *
 * Provided by `provideInth()`. Build your own consent UI on it when the
 * stock surfaces don't fit; the policy still decides which actions show.
 *
 * @example
 * ```ts
 * @Component({
 *   selector: 'app-banner',
 *   changeDetection: ChangeDetectionStrategy.OnPush,
 *   template: `
 *     @if (headless.banner().isVisible) {
 *       @for (action of headless.banner().actions; track action) {
 *         <button type="button" (click)="headless.performAction(action)">{{ action }}</button>
 *       }
 *     }
 *   `,
 * })
 * export class AppBanner {
 *   protected readonly headless = inject(HeadlessConsent);
 * }
 * ```
 */
@Injectable()
export class HeadlessConsent {
	readonly #consent = inject(ConsentManager);
	readonly #session = inject(ConsentSession, { optional: true });

	/** Which consent surface is open. */
	readonly activeUI: Signal<ActiveUI> = this.#consent.activeUI;

	/** The first-layer prompt's presentation, and whether it is open. */
	readonly banner: Signal<HeadlessConsentSurfaceState> = computed(() =>
		this.#resolve('banner')
	);

	/** The preference center's presentation, and whether it is open. */
	readonly dialog: Signal<HeadlessConsentSurfaceState> = computed(() =>
		this.#resolve('dialog')
	);

	openBanner(): void {
		this.#consent.setActiveUI('banner');
	}

	/** Open the preference dialog. */
	openDialog(): void {
		this.#consent.setActiveUI('dialog');
	}

	/** Close whichever surface is open. */
	closeUI(): void {
		this.#consent.setActiveUI('none');
	}

	/**
	 * Record an opt-out in one click and open the confirmation view under an
	 * opt-out policy. Under other policy models, open the preference dialog.
	 */
	optOut(context?: { uiSource?: SaveUISource }): Promise<OptOutResult> {
		return this.#consent.requestOptOut(context);
	}

	/**
	 * Perform one consent action: `accept` and `reject` record a bulk choice,
	 * `save` records the draft, `dismiss` dismisses a notice, and `customize`
	 * opens the dialog.
	 *
	 * @throws {Error} When the save fails.
	 */
	async performAction(action: HeadlessConsentAction): Promise<void> {
		if (this.#session) {
			if (isDevMode() && !warnedPerformAction) {
				warnedPerformAction = true;
				console.warn(
					'@inth/angular: HeadlessConsent.performAction is deprecated under a contract-2 session; use ConsentSession.press() or the inthControl directive.'
				);
			}
			this.#session.act(
				action,
				this.#consent.activeUI() === 'dialog' ? 'settings' : 'first',
				'custom-ui'
			);
			return;
		}
		switch (action) {
			case 'dismiss':
				await this.#consent.dismissNotice();
				return;
			case 'save':
				await this.#consent.saveConsents('custom');
				return;
			case 'accept':
				await this.#consent.saveConsents('all');
				return;
			case 'reject':
				await this.#consent.saveConsents('necessary');
				return;
			default:
				this.#consent.setActiveUI('dialog');
		}
	}

	/**
	 * Record the draft. Same as `performAction('save')`.
	 *
	 * @throws {Error} When the save fails or the draft is stale.
	 */
	async saveCustomPreferences(): Promise<void> {
		await this.#consent.saveConsents('custom');
	}

	#resolve(surface: 'banner' | 'dialog'): HeadlessConsentSurfaceState {
		const session = this.#session;
		const state = session?.state();
		const banner = surface === 'banner';
		const resolved = resolveConsentPresentation({
			policy: this.#consent.policyRule(),
			presentation: this.#consent.presentation(),
			surface: banner ? 'prompt' : 'preferences',
		});
		const activeUI = this.#consent.activeUI();
		if (!state) {
			return { ...resolved, isVisible: activeUI === surface };
		}
		// Contract 2: the envelope decides the actions and when they show
		// (§4.2), and the controller resolves the prompt's Card, Banner or
		// Drawer and its blocking from the envelope and the host (§4.3).
		const actions = banner ? state.banner?.footer : state.settings;
		return {
			...resolved,
			...(banner
				? { blocking: state.blocking, container: state.layout }
				: undefined),
			actionGroups:
				actions?.actionGroups ?? (banner ? [] : resolved.actionGroups),
			isVisible: banner
				? state.banner !== null && activeUI !== 'dialog'
				: activeUI === 'dialog',
			orderedActions:
				actions?.orderedActions ?? (banner ? [] : resolved.orderedActions),
			primaryActions:
				actions?.primaryActions ?? (banner ? [] : resolved.primaryActions),
		};
	}
}
