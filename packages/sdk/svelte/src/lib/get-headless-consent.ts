import { resolveConsentPresentation } from '@inth/sdk/engine';
import type {
	ConsentKernel,
	ConsentSnapshot,
	PresentationAction,
	SaveUISource,
} from '@inth/sdk/engine';

import type {
	ConsentManagerState,
	HeadlessConsentSurfaceState,
	SaveType,
	SvelteIABState,
} from './consent-context.model';
import { getConsentContext } from './get-consent-context.svelte';
import { getSessionSurface, warnSessionDeprecation } from './session-binding';
import type { SessionSurface } from './session-binding';

export const getConsentKernel = function getConsentKernel(): ConsentKernel {
	return getConsentContext().kernel;
};

export const getSnapshot = function getSnapshot(): ConsentSnapshot {
	return getConsentContext().snapshot;
};

const SAVE_ACTIONS = {
	all: 'accept',
	custom: 'save',
	necessary: 'reject',
} as const satisfies Record<SaveType, PresentationAction>;

/** A legacy action on the banner while it offers it, else in settings; recorded as `custom-ui`. */
const sessionAct = function sessionAct(
	surface: SessionSurface,
	action: PresentationAction
): void {
	const onBanner = surface.state.banner?.footer.controls[action] !== undefined;
	surface
		.actions(
			onBanner || action === 'dismiss' || action === 'customize'
				? 'banner'
				: 'dialog'
		)
		.as('custom-ui')
		.act(action, surface.host);
};

/**
 * Returns the reactive consent manager controller for the current component.
 *
 * Exposes both readable state (`consents`, `activeUI`, `model`, …) and
 * mutators (`setConsent`, `saveConsents`, `setActiveUI`, `setLanguage`, …).
 * This is the primary API for reading and writing consent from inside your
 * own components. React has no single equivalent; it reads each field
 * through its own hook, such as `useConsent()` or `useActiveUI()`.
 *
 * Must be called inside a component tree wrapped in `<InthProvider>`.
 */
export const getConsentManager =
	function getConsentManager(): ConsentManagerState {
		const { state } = getConsentContext();
		const surface = getSessionSurface();
		if (!surface) {
			return state;
		}
		// Contract 2: a bulk or custom save presses the envelope's controls (§4.5).
		return Object.create(state, {
			saveConsents: {
				value(type: SaveType) {
					warnSessionDeprecation(
						'getConsentManager().saveConsents',
						'getConsentSession().control(id).press'
					);
					sessionAct(surface, SAVE_ACTIONS[type]);
					return Promise.resolve();
				},
			},
		}) as ConsentManagerState;
	};

/** No footer: the banner is not open. */
const NO_ACTIONS = {
	actionGroups: [] as PresentationAction[][],
	orderedActions: [] as PresentationAction[],
	primaryActions: [] as PresentationAction[],
};

const resolveHeadlessSurface = (
	consent: ConsentManagerState,
	surface: 'banner' | 'dialog',
	session: SessionSurface | null
): HeadlessConsentSurfaceState => {
	const resolved = resolveConsentPresentation({
		policy: consent.policyRule,
		presentation: consent.presentation,
		surface: surface === 'banner' ? 'prompt' : 'preferences',
	});
	if (!session) {
		return { ...resolved, isVisible: consent.activeUI === surface };
	}
	// Contract 2: the envelope decides the actions and the container (§4.2).
	const { state } = session;
	if (surface === 'banner') {
		return {
			...resolved,
			...(state.banner?.footer ?? NO_ACTIONS),
			blocking: state.blocking,
			container: state.layout ?? resolved.container,
			isVisible: state.banner !== null && consent.activeUI !== 'dialog',
		};
	}
	return {
		...resolved,
		...state.settings,
		isVisible: consent.activeUI === 'dialog',
	};
};

export const getHeadlessConsent = function getHeadlessConsent() {
	const consent = getConsentContext().state;
	const session = getSessionSurface();
	const performSession = (action: PresentationAction) => {
		warnSessionDeprecation(
			'getHeadlessConsent().performAction',
			'getConsentSession().control(id).press'
		);
		sessionAct(session as SessionSurface, action);
	};
	return {
		get activeUI() {
			return consent.activeUI;
		},
		get banner() {
			return resolveHeadlessSurface(consent, 'banner', session);
		},
		closeUI() {
			consent.setActiveUI('none');
		},
		get dialog() {
			return resolveHeadlessSurface(consent, 'dialog', session);
		},
		openBanner() {
			consent.setActiveUI('banner');
		},
		openDialog() {
			consent.setActiveUI('dialog');
		},
		// Contract 2: the kernel's `optOut()` presses the envelope's right links.
		optOut(context?: { uiSource?: SaveUISource }) {
			return consent.requestOptOut(context);
		},
		async performAction(
			action: 'accept' | 'reject' | 'customize' | 'dismiss' | 'save'
		) {
			if (session) {
				performSession(action);
				return;
			}
			if (action === 'dismiss') {
				await consent.dismissNotice();
				return;
			}
			if (action === 'save') {
				await consent.saveConsents('custom');
				return;
			}
			if (action === 'accept') {
				await consent.saveConsents('all');
				return;
			}
			if (action === 'reject') {
				await consent.saveConsents('necessary');
				return;
			}
			consent.setActiveUI('dialog');
		},
		async saveCustomPreferences() {
			if (session) {
				performSession('save');
				return;
			}
			await consent.saveConsents('custom');
		},
	};
};

export const getIAB = function getIAB(): SvelteIABState | null {
	return getConsentContext().state.iab;
};
