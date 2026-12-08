import { resolveConsentPresentation } from '@inth/sdk/engine';
import type {
	ConsentKernel,
	ConsentSnapshot,
	PresentationAction,
	SaveUISource,
} from '@inth/sdk/engine';

import { getRawConsentContext as getConsentContext } from './consent-context-key';
import type {
	ConsentManagerState,
	HeadlessConsentSurfaceState,
	SaveType,
	SvelteIABState,
} from './consent-context.model';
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

/** Routes a legacy action through the session envelope, recorded as `custom-ui`. */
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
 * Returns the reactive consent store controller for the current component.
 *
 * Exposes readable session state (`effectivePermissions`, `firstLayer`,
 * `gates`, `activeUI`, `has`, `isVendorAllowed`, …) and mutators
 * (`saveConsents`, `setActiveUI`, `setLanguage`, …).
 *
 * Must be called inside a component tree wrapped in `<InthProvider>`.
 */
export const getConsentStore = function getConsentStore(): ConsentManagerState {
	const { state } = getConsentContext();
	const surface = getSessionSurface();
	if (!surface) {
		return state;
	}
	return Object.create(state, {
		saveConsents: {
			value(type: SaveType) {
				if (surface.state.envelope) {
					warnSessionDeprecation(
						'getConsentManager().saveConsents',
						'getConsentSession().control(id).press'
					);
					sessionAct(surface, SAVE_ACTIONS[type]);
					return Promise.resolve();
				}
				return state.saveConsents(type);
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
	policy: ConsentSnapshot['policyRule'],
	surface: 'banner' | 'dialog',
	session: SessionSurface | null
): HeadlessConsentSurfaceState => {
	const resolved = resolveConsentPresentation({
		policy,
		presentation: consent.presentation,
		surface: surface === 'banner' ? 'prompt' : 'preferences',
	});
	if (!session) {
		return { ...resolved, isVisible: consent.activeUI === surface };
	}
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
		...(state.settings ?? NO_ACTIONS),
		isVisible: consent.activeUI === 'dialog',
	};
};

export const getHeadlessConsent = function getHeadlessConsent() {
	const context = getConsentContext();
	const consent = context.state;
	const session = getSessionSurface();
	const performSession = (action: PresentationAction) => {
		if (!session) {
			return;
		}
		warnSessionDeprecation(
			'getHeadlessConsent().performAction',
			'getConsentSession().control(id).press'
		);
		sessionAct(session, action);
	};
	return {
		get activeUI() {
			return consent.activeUI;
		},
		get banner() {
			return resolveHeadlessSurface(
				consent,
				context.snapshot.policyRule,
				'banner',
				session
			);
		},
		closeUI() {
			consent.setActiveUI('none');
		},
		get dialog() {
			return resolveHeadlessSurface(
				consent,
				context.snapshot.policyRule,
				'dialog',
				session
			);
		},
		openBanner() {
			consent.setActiveUI('banner');
		},
		openDialog() {
			consent.setActiveUI('dialog');
		},
		optOut(optOutContext?: { uiSource?: SaveUISource }) {
			return consent.requestOptOut(optOutContext);
		},
		async performAction(
			action: 'accept' | 'reject' | 'customize' | 'dismiss' | 'save'
		) {
			if (session?.state.envelope) {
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
			if (session?.state.envelope) {
				performSession('save');
				return;
			}
			await consent.saveConsents('custom');
		},
	};
};

/** @deprecated Use {@link getConsentStore}. Kept for c15t backwards compatibility. */
export const getConsentManager = getConsentStore;

export const getIAB = function getIAB(): SvelteIABState | null {
	return getConsentContext().state.iab;
};
