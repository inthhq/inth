import {
	allConsentNames,
	applyExperimentAssignment,
	applyExperimentTheme,
	consentTypes as defaultConsentTypes,
	contractTwoHas,
} from '@inth/sdk/engine';
import type {
	ActiveUI,
	AllConsentNames,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	HasCondition,
	HasTarget,
	KernelActiveUI,
	Model,
	SaveUISource,
} from '@inth/sdk/engine';
import {
	optOutConsentSurface,
	showConsentSurface,
} from '@inth/sdk/surface-actions';
import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import { getContext, setContext } from 'svelte';

import type {
	ConsentContextValue,
	ConsentControllerOptions,
	ConsentManagerState,
	SaveType,
} from './consent-context.model';
import { sessionSurface } from './session-binding';

const CONSENT_CONTEXT_KEY = Symbol('inth-v3-consent');

/** Whether the resolved policies session carries the `iab-tcf` adapter. */
export const isSessionIAB = function isSessionIAB(
	snapshot: ConsentSnapshot
): boolean {
	return (
		snapshot.policy?.adapters?.some((adapter) => adapter.kind === 'iab-tcf') ===
		true
	);
};

const toActiveUI = function toActiveUI(ui: KernelActiveUI): ActiveUI {
	return (ui ?? 'none') as ActiveUI;
};

/** Metadata for the displayed categories, in order. */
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

	const sessionState = () => options.getSessionStore()?.state ?? null;

	// oxlint-disable-next-line sort-keys -- Preserve declaration order, interface shape, and public API.
	const controller: ConsentManagerState = {
		get activeUI() {
			return toActiveUI(getSnapshotLocal().activeUI);
		},
		get branding() {
			return getSnapshotLocal().branding;
		},
		get consentCategories(): AllConsentNames[] {
			return options.getConsentCategories();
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
		has(target: HasTarget | HasCondition<AllConsentNames>) {
			const store = options.getSessionStore();
			if (store?.state.envelope) {
				return sessionSurface(store).has(target);
			}
			return contractTwoHas(getSnapshotLocal(), target);
		},
		isVendorAllowed(vendorId: string) {
			return controller.has({ service: vendorId });
		},
		dismissNotice() {
			return getKernel().commands.dismissNotice();
		},
		requestOptOut(context?: { uiSource?: SaveUISource }) {
			return optOutConsentSurface(getKernel(), context);
		},
		get iab() {
			return options.getIAB();
		},
		get legalLinks() {
			return options.getLegalLinks();
		},
		get manager() {
			return null;
		},
		get model(): Model {
			const snapshot = getSnapshotLocal();
			if (isSessionIAB(snapshot)) {
				return 'iab';
			}
			return snapshot.model;
		},
		get hasPolicy() {
			const snapshot = getSnapshotLocal();
			const env = sessionState();
			return snapshot.policy !== null || env?.envelope !== null;
		},
		get hasConsentUi() {
			const snapshot = getSnapshotLocal();
			if (snapshot.externalPermissions) {
				return false;
			}
			if (isSessionIAB(snapshot)) {
				return true;
			}
			const env = sessionState();
			if (env?.envelope) {
				return (
					env.banner !== null ||
					env.rowViews.length > 0 ||
					env.rightEntries.length > 0
				);
			}
			return snapshot.firstLayer !== 'none';
		},
		get hasConsentPreferences() {
			const snapshot = getSnapshotLocal();
			if (snapshot.externalPermissions) {
				return true;
			}
			return controller.hasConsentUi;
		},

		get effectivePermissions() {
			return getSnapshotLocal().effectivePermissions;
		},
		get firstLayer() {
			return getSnapshotLocal().firstLayer;
		},
		get gates() {
			return getSnapshotLocal().gates;
		},
		get policy() {
			return getSnapshotLocal().policy;
		},
		get session() {
			return getSnapshotLocal().session;
		},
		get wording() {
			return getSnapshotLocal().wording;
		},
		get signals() {
			return getSnapshotLocal().signals;
		},
		get promptRequirement() {
			return getSnapshotLocal().promptRequirement;
		},
		get privacySignals() {
			return getSnapshotLocal().privacySignals;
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
			const kernel = getKernel();
			let input: 'all' | 'none' | undefined;
			if (type === 'all') {
				input = 'all';
			} else if (type === 'necessary') {
				input = 'none';
			}
			if (input) {
				const result = await kernel.commands.save(input);
				if (!result.ok) {
					throw new Error('Unable to save preferences.');
				}
				return;
			}
			const store = options.getSessionStore();
			if (store) {
				const surface = sessionSurface(store);
				const ok = await surface
					.actions('dialog')
					.as('custom-ui')
					.acted('save', surface.host);
				if (!ok) {
					throw new Error('Unable to save preferences.');
				}
			}
		},
		setActiveUI(ui: ActiveUI) {
			showConsentSurface(getKernel(), ui as KernelActiveUI);
		},
		setLanguage(code: string) {
			options.setLanguage(code);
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
				'inth: no consent context. Wrap your app with <InthProvider> from @inth/svelte.'
			);
		}
		return context;
	};
