import {
	allConsentNames,
	applyExperimentAssignment,
	applyExperimentTheme,
	consentTypes as defaultConsentTypes,
	contractTwoHas,
	has as evaluateHas,
	resolveConsentPresentation,
	vendorsListedUnder,
} from '@inth/sdk/engine';
import type {
	ActiveUI,
	AllConsentNames,
	ConsentExperiment,
	ConsentKernel,
	ConsentPresentation,
	ExperimentAssignment,
	ResolvedConsentPresentation,
	ConsentSnapshot,
	ConsentState,
	ConsentType,
	HasCondition,
	HasTarget,
	KernelActiveUI,
	KernelIABState,
	Model,
	PresentationAction,
	ResolvedVendor,
} from '@inth/sdk/engine';
import type { createPreferenceDraft } from '@inth/sdk/preference-draft';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	hasConsentPreferences,
	hasConsentUI,
	isSnapshotVendorAllowed,
	saveConsentSurface,
	showConsentSurface,
} from '@inth/sdk/surface-actions';
import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import type { CompleteTranslations } from '@inth/sdk/translations';
import type { Theme, UIOptions } from '@inth/sdk/ui/theme';
import { getContext, setContext } from 'svelte';

import type { DialogPreload } from './dialog-warming';
import { getSessionSurface, warnSessionDeprecation } from './session-binding';
import type { SessionSurface } from './session-binding';
import type { ConsentManagerOptions } from './types';

const CONSENT_CONTEXT_KEY = Symbol('inth-v3-consent');
const THEME_CONTEXT_KEY = Symbol('inth-v3-theme');

export type SaveType = 'all' | 'custom' | 'necessary';

export interface SvelteIABState extends KernelIABState {
	config: {
		enabled: boolean;
		cmpId: number | null;
	};
	isLoadingGVL: boolean;
	nonIABVendors: KernelIABState['customVendors'];
	preferenceCenterTab: 'purposes' | 'vendors';
	setPreferenceCenterTab: (tab: 'purposes' | 'vendors') => void;
	setVendorConsent: (vendorId: string | number, value: boolean) => void;
	setVendorLegitimateInterest: (
		vendorId: string | number,
		value: boolean
	) => void;
	setPurposeConsent: (purposeId: number, value: boolean) => void;
	setPurposeLegitimateInterest: (purposeId: number, value: boolean) => void;
	/** Object to a purpose's legitimate interest, for it and its vendors. */
	setPurposeObjection: (purposeId: number, objected: boolean) => void;
	setSpecialFeatureOptIn: (featureId: number, value: boolean) => void;
	/** Set consent for a Google ad tech provider (Additional Consent). */
	setAdTechProviderConsent: (providerId: number, value: boolean) => void;
	acceptAll: () => void;
	rejectAll: () => void;
	save: () => Promise<void>;
}

export interface ConsentDraftState {
	readonly values: Partial<ConsentState>;
	/**
	 * Granted flag per declared vendor. Seeded from the denials the gate
	 * honors, so a vendor declared `disabled` reads `true` whatever an older
	 * record says; every vendor not denied is `true`. Empty under an `iab`
	 * policy.
	 */
	readonly vendors: Readonly<Record<string, boolean>>;
	readonly isStale: boolean;
	set: (name: AllConsentNames, value: boolean) => void;
	/**
	 * Stage one vendor's grant. Recorded by the next save. Ignored for a
	 * vendor that is not declared or is declared `disabled`, since the kernel
	 * would drop the grant on save.
	 *
	 * @param vendorId - Vendor slug as declared in `vendors` or on a script.
	 * @param granted - Whether the vendor may load once the draft is saved.
	 */
	setVendor: (vendorId: string, granted: boolean) => void;
	reset: () => void;
	save: (categories: readonly AllConsentNames[]) => Promise<void>;
}

export interface ConsentManagerState extends Pick<
	ConsentSnapshot,
	| 'explicitChoice'
	| 'effectivePermissions'
	| 'promptRequirement'
	| 'noticeDismissal'
	| 'privacySignals'
	| 'resolution'
	| 'policyRule'
	| 'restrictions'
	| 'nextDeadline'
	| 'subject'
	| 'evaluatedAt'
	| 'evaluationPolicy'
	| 'policyPending'
	| 'location'
	| 'overrides'
	| 'revision'
	| 'translations'
	| 'user'
	| 'vendors'
	| 'vendorChoice'
> {
	activeUI: ActiveUI;
	branding: ConsentSnapshot['branding'];

	selectedConsents: Partial<ConsentState>;
	selectedConsentTypes: Partial<ConsentState>;
	/** Granted flag per declared vendor in the draft. */
	selectedVendors: Readonly<Record<string, boolean>>;
	/** The configured presentation with the assigned experiment arm merged over it. */
	presentation?: ConsentPresentation;
	/** The presentation experiment arm this visitor runs, or `null`. */
	experiment: Readonly<ExperimentAssignment> | null;
	/** The configured theme with the assigned experiment arm's theme merged over it. */
	theme?: Theme;
	readonly draft: ConsentDraftState;
	consentCategories: AllConsentNames[];
	consentTypes: ConsentType[];
	iab: SvelteIABState | null;
	manager: null;
	model: Model;
	/**
	 * Whether a policy rule is resolved for this visitor. Every Inth consent
	 * surface renders nothing until one is: an unconfigured, failed, or
	 * unmatched resolution leaves nothing to consent to, and the surfaces
	 * appear on their own once a later init supplies a rule.
	 */
	hasPolicy: boolean;
	/**
	 * Whether the resolved rule owes any consent UI. A prompt owes a banner
	 * and a preference center; rights owe a way back to preferences. A `none`
	 * rule with no rights owes neither, so every surface stays hidden while
	 * the permissions it grants apply. `false` until a rule is resolved.
	 */
	hasConsentUi: boolean;
	/** Whether Inth or an external CMP offers a preferences control. */
	hasConsentPreferences: boolean;
	legalLinks: ConsentManagerOptions['legalLinks'];
	/**
	 * The copy the surfaces render: the active language bundle with English
	 * filling every key it leaves out.
	 */
	copy: CompleteTranslations;
	getDisplayedConsents: () => ConsentType[];
	/**
	 * The vendors listed under one category: presentable, naming that
	 * category, without a negation. Empty under an `iab` policy, where the
	 * TC string decides and vendor rows are not shown.
	 *
	 * @returns The vendors to list, in declared order.
	 */
	getDisplayedVendors: (category: AllConsentNames) => ResolvedVendor[];
	/**
	 * Whether a purpose, a service or one of a service's operations may
	 * run: the one `has()` every framework shares, at the snapshot's clock.
	 * A category condition still works and is deprecated.
	 */
	has: (target: HasTarget | HasCondition<AllConsentNames>) => boolean;
	/**
	 * Whether one vendor may load: it is declared, its category condition
	 * passes, and outside IAB the visitor has not turned it off. Under
	 * contract 2 the vendor id is a service id: `has({ service: vendorId })`.
	 *
	 * @param vendorId - Vendor id as declared in `vendors`, on a script or by
	 * the backend.
	 * @returns `true` while the vendor may load. An id nothing declares, such
	 * as a typo, returns `false` and logs a development warning.
	 */
	isVendorAllowed: (vendorId: string) => boolean;
	dismissNotice: () => Promise<unknown>;
	saveConsents: (type: SaveType) => Promise<void>;
	setActiveUI: (ui: ActiveUI, options?: { force?: boolean }) => void;
	setConsent: (name: AllConsentNames, value: boolean) => void;
	setLanguage: (code: string) => void;
	setSelectedConsent: (name: AllConsentNames, value: boolean) => void;
	/**
	 * Stage one vendor's grant on the draft. Recorded by the next save.
	 *
	 * @param vendorId - Vendor slug as declared in `vendors` or on a script.
	 * @param granted - Whether the vendor may load once the draft is saved.
	 */
	setSelectedVendor: (vendorId: string, granted: boolean) => void;
	subscribeToConsentChanges: (
		listener: (state: ConsentState) => void
	) => () => void;
}

export interface ConsentContextValue {
	readonly clearRecords: () => void;
	/**
	 * Start the provider's draft with the draft module a preference surface
	 * imported, so it renders seeded values in its first render.
	 *
	 * @internal
	 */
	readonly provideDraft: (create: typeof createPreferenceDraft) => void;
	readonly kernel: ConsentKernel;
	/** The runtime the provider renders, owned or borrowed. */
	readonly runtime: ConsentRuntime;
	readonly snapshot: ConsentSnapshot;
	readonly state: ConsentManagerState;
	readonly manager: ConsentKernel;
}

export interface ThemeContextValue {
	readonly theme?: Theme;
	readonly noStyle?: boolean;
	readonly disableAnimation?: boolean;
	readonly scrollLock?: boolean;
	readonly trapFocus?: boolean;
	readonly colorScheme?: UIOptions['colorScheme'];
	readonly legalLinks?: ConsentManagerOptions['legalLinks'];
	readonly preloadDialog?: DialogPreload;
	/** `false` when the app imports `styles.css` itself. */
	readonly styles?: boolean;
	/** CSP nonce for the `<style>` elements the surfaces add. */
	readonly nonce?: string;
}

export interface ConsentControllerOptions {
	/** The runtime's one clear sequence. */
	clearRecords: () => void;
	setLanguage: (code: string) => void;
	getSnapshot: () => ConsentSnapshot;
	getDraft: () => ConsentDraftState;
	getIAB: () => SvelteIABState | null;
	getConsentCategories: () => AllConsentNames[];
	getLegalLinks: () => ConsentManagerOptions['legalLinks'];
	getPresentation: () => ConsentPresentation | undefined;
	getExperiment?: () => ConsentExperiment | undefined;
	getTheme?: () => Theme | undefined;
	/** See {@link ConsentContextValue.provideDraft}. */
	provideDraft: (create: typeof createPreferenceDraft) => void;
	/** See {@link ConsentContextValue.runtime}. */
	runtime: ConsentRuntime;
}

const toActiveUI = function toActiveUI(ui: KernelActiveUI): ActiveUI {
	return (ui ?? 'none') as ActiveUI;
};

/** Metadata for the displayed categories, in the draft's order. */
const displayedConsentTypes = function displayedConsentTypes(
	categories: readonly AllConsentNames[]
) {
	const names =
		categories.length > 0
			? categories
			: (allConsentNames as readonly AllConsentNames[]);
	return names.flatMap((name) =>
		defaultConsentTypes
			.filter((type) => type.name === name)
			.map((type) => ({ ...type, display: true }))
	);
};

const createConsentState = function createConsentState(
	getKernel: () => ConsentKernel,
	options: ConsentControllerOptions
): ConsentManagerState {
	const getSnapshotLocal = options.getSnapshot;

	// oxlint-disable-next-line sort-keys -- Preserve declaration order, interface shape, and public compatibility.
	const controller: ConsentManagerState = {
		get activeUI() {
			return toActiveUI(getSnapshotLocal().activeUI);
		},
		get branding() {
			return getSnapshotLocal().branding;
		},
		// The draft's displayed categories: `necessary` plus the choice scope.
		get consentCategories(): AllConsentNames[] {
			return options.getConsentCategories();
		},
		get draft() {
			return options.getDraft();
		},
		get presentation() {
			return applyExperimentAssignment(
				options.getPresentation(),
				options.getExperiment?.(),
				getSnapshotLocal().experiment
			);
		},
		get experiment() {
			return getSnapshotLocal().experiment;
		},
		get theme() {
			return applyExperimentTheme(
				options.getTheme?.(),
				options.getExperiment?.(),
				getSnapshotLocal().experiment
			);
		},
		get consentTypes() {
			return displayedConsentTypes(controller.consentCategories);
		},

		getDisplayedConsents() {
			return displayedConsentTypes(controller.consentCategories);
		},
		getDisplayedVendors(category: AllConsentNames) {
			return vendorsListedUnder(getSnapshotLocal(), category);
		},
		has(target: HasTarget | HasCondition<AllConsentNames>) {
			const snapshot = getSnapshotLocal();
			if (snapshot.contract === 2) {
				return contractTwoHas(snapshot, target);
			}
			if (typeof target === 'object' && 'service' in target) {
				return (
					!('operation' in target) &&
					isSnapshotVendorAllowed(snapshot, target.service)
				);
			}
			return evaluateHas(target, snapshot.effectivePermissions as ConsentState);
		},
		isVendorAllowed(vendorId: string) {
			const snapshot = getSnapshotLocal();
			return snapshot.contract === 2
				? contractTwoHas(snapshot, { service: vendorId })
				: isSnapshotVendorAllowed(snapshot, vendorId);
		},
		dismissNotice() {
			return getKernel().commands.dismissNotice();
		},
		get iab() {
			return options.getIAB();
		},
		get legalLinks() {
			return options.getLegalLinks();
		},
		get location() {
			return getSnapshotLocal().location;
		},
		get manager() {
			return null;
		},
		get model() {
			return getSnapshotLocal().iab?.enabled
				? 'iab'
				: getSnapshotLocal().policyRule.model;
		},
		get hasPolicy() {
			return getSnapshotLocal().resolution.status === 'matched';
		},
		get hasConsentPreferences() {
			return hasConsentPreferences(getSnapshotLocal());
		},
		get hasConsentUi() {
			return hasConsentUI(getSnapshotLocal());
		},

		get explicitChoice() {
			return getSnapshotLocal().explicitChoice;
		},
		get effectivePermissions() {
			return getSnapshotLocal().effectivePermissions;
		},
		get promptRequirement() {
			return getSnapshotLocal().promptRequirement;
		},
		get noticeDismissal() {
			return getSnapshotLocal().noticeDismissal;
		},
		get privacySignals() {
			return getSnapshotLocal().privacySignals;
		},
		get resolution() {
			return getSnapshotLocal().resolution;
		},
		get policyRule() {
			return getSnapshotLocal().policyRule;
		},
		get restrictions() {
			return getSnapshotLocal().restrictions;
		},
		get nextDeadline() {
			return getSnapshotLocal().nextDeadline;
		},
		get subject() {
			return getSnapshotLocal().subject;
		},
		get evaluatedAt() {
			return getSnapshotLocal().evaluatedAt;
		},
		get evaluationPolicy() {
			return getSnapshotLocal().evaluationPolicy;
		},
		get overrides() {
			return getSnapshotLocal().overrides;
		},

		get policyPending() {
			return getSnapshotLocal().policyPending;
		},

		get revision() {
			return getSnapshotLocal().revision;
		},
		async saveConsents(type: SaveType) {
			// The kernel this action started on, even if `enabled` swaps it.
			const kernel = getKernel();
			const draft = options.getDraft();
			// The surface closes in this task once the kernel has recorded the
			// choice; see `saveConsentSurface`. The draft follows the record,
			// so edits staged while the request runs stay staged. A stale
			// draft rejects before recording and leaves the surface open.
			const result = await saveConsentSurface(kernel, async () => {
				if (type === 'custom') {
					await draft.save(controller.consentCategories);
					return { ok: true };
				}
				// No category list: the kernel narrows a bulk choice to its own
				// choice scope, the categories the draft displays.
				const pending = kernel.commands.save(type === 'all' ? 'all' : 'none');
				// A bulk choice supersedes every staged edit, even one that
				// records nothing new.
				draft.reset();
				return pending;
			});
			if (!result.ok) {
				throw new Error('Unable to save preferences.');
			}
		},
		get selectedConsents() {
			return options.getDraft().values;
		},
		get selectedConsentTypes() {
			return options.getDraft().values;
		},
		get selectedVendors() {
			return options.getDraft().vendors;
		},
		setActiveUI(ui: ActiveUI) {
			showConsentSurface(getKernel(), ui as KernelActiveUI);
		},
		setConsent(name: AllConsentNames, value: boolean) {
			options.getDraft().set(name, value);
		},
		setLanguage(code: string) {
			options.setLanguage(code);
		},
		setSelectedConsent(name: AllConsentNames, value: boolean) {
			options.getDraft().set(name, value);
		},
		setSelectedVendor(vendorId: string, granted: boolean) {
			options.getDraft().setVendor(vendorId, granted);
		},

		subscribeToConsentChanges(listener: (state: ConsentState) => void) {
			return getKernel().subscribe((snapshot: ConsentSnapshot) =>
				listener(snapshot.effectivePermissions as ConsentState)
			);
		},

		get copy() {
			return resolveSurfaceTranslations(getSnapshotLocal());
		},
		get translations() {
			return getSnapshotLocal().translations;
		},
		get vendorChoice() {
			return getSnapshotLocal().vendorChoice;
		},
		get vendors() {
			return getSnapshotLocal().vendors;
		},
		get user() {
			return getSnapshotLocal().user;
		},
	};

	return controller;
};

/**
 * @param getKernel - The kernel the provider renders now. It changes when
 * the runtime's `enabled` toggles.
 */
export const setConsentContext = function setConsentContext(
	getKernel: () => ConsentKernel,
	options: ConsentControllerOptions
): void {
	const consentState = createConsentState(getKernel, options);
	setContext(CONSENT_CONTEXT_KEY, {
		clearRecords: options.clearRecords,
		get kernel() {
			return getKernel();
		},
		get manager() {
			return getKernel();
		},
		provideDraft: options.provideDraft,
		runtime: options.runtime,
		get snapshot() {
			return options.getSnapshot();
		},
		get state() {
			return consentState;
		},
	} satisfies ConsentContextValue);
};

export const getConsentContext =
	function getConsentContext(): ConsentContextValue {
		const context = getContext<ConsentContextValue | undefined>(
			CONSENT_CONTEXT_KEY
		);
		if (!context) {
			throw new Error(
				'inth: no v3 consent context. Wrap your app with <InthProvider options={...}> from @inth/svelte.'
			);
		}
		return context;
	};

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

export interface HeadlessConsentSurfaceState extends ResolvedConsentPresentation {
	isVisible: boolean;
}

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
		override:
			surface === 'banner' && session
				? { ...session.state.layout, blocking: session.state.blocking }
				: undefined,
		policy: consent.policyRule,
		presentation: consent.presentation,
		surface: surface === 'banner' ? 'prompt' : 'preferences',
	});
	if (!session) {
		return { ...resolved, isVisible: consent.activeUI === surface };
	}
	// Contract 2: the envelope decides the actions and container (§4.2).
	const { state } = session;
	if (surface === 'banner') {
		return {
			...resolved,
			...(state.banner?.footer ?? NO_ACTIONS),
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

export const setThemeContext = function setThemeContext(
	value: ThemeContextValue
): void {
	setContext(THEME_CONTEXT_KEY, value);
};

export const getThemeContext = function getThemeContext(): ThemeContextValue {
	return (
		getContext<ThemeContextValue | undefined>(THEME_CONTEXT_KEY) ?? {
			colorScheme: 'system',
			disableAnimation: false,
			noStyle: false,
			scrollLock: undefined,
			trapFocus: undefined,
		}
	);
};
