import { computed, inject, Injectable } from '@angular/core';
import type { Signal } from '@angular/core';
import type {
	ActiveUI,
	OptOutResult,
	PresentationAction,
	SaveUISource,
} from '@inth/sdk/engine';
import type { SurfaceLayout } from '@inth/sdk/ui/utils/envelope-surface';

import { ConsentSession } from '../shared/consent-session';
import { ConsentManager } from './consent-manager';

/** A surface's resolved presentation from the policies session, and whether it is open. */
export interface HeadlessConsentSurfaceState {
	readonly isVisible: boolean;
	readonly actionGroups: readonly (readonly PresentationAction[])[];
	readonly orderedActions: readonly PresentationAction[];
	readonly primaryActions: readonly PresentationAction[];
	readonly blocking?: boolean;
	readonly container?: SurfaceLayout | null;
}

/** An action a headless surface performs. */
export type HeadlessConsentAction =
	| 'accept'
	| 'reject'
	| 'customize'
	| 'dismiss'
	| 'save';

/**
 * The state and actions a custom banner or dialog needs, resolved from the
 * policies session's envelope.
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
 *       @for (action of headless.banner().orderedActions; track action) {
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
	readonly #session = inject(ConsentSession);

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
	 * Exercise the policy's opt-out rights through the session.
	 */
	optOut(context?: { uiSource?: SaveUISource }): Promise<OptOutResult> {
		return this.#consent.requestOptOut(context);
	}

	/**
	 * Perform one consent action through the policies session: `accept` and
	 * `reject` record a bulk choice, `save` records the draft, `dismiss`
	 * acknowledges a notice, and `customize` opens the dialog.
	 */
	performAction(action: HeadlessConsentAction): Promise<void> {
		this.#session.act(
			action,
			this.#consent.activeUI() === 'dialog' ? 'settings' : 'first',
			'custom-ui'
		);
		return Promise.resolve();
	}

	/** Record the staged settings draft. Same as `performAction('save')`. */
	saveCustomPreferences(): Promise<void> {
		return this.performAction('save');
	}

	#resolve(surface: 'banner' | 'dialog'): HeadlessConsentSurfaceState {
		const state = this.#session.state();
		const banner = surface === 'banner';
		const activeUI = this.#consent.activeUI();
		const actions = banner ? state.banner?.footer : state.settings;
		return {
			actionGroups: actions?.actionGroups ?? [],
			...(banner
				? { blocking: state.blocking, container: state.layout }
				: undefined),
			isVisible: banner
				? state.banner !== null &&
					activeUI !== 'dialog' &&
					!this.#consent.isIABActive()
				: activeUI === 'dialog' &&
					state.settings !== null &&
					!this.#consent.isIABActive(),
			orderedActions: actions?.orderedActions ?? [],
			primaryActions: actions?.primaryActions ?? [],
		};
	}
}
