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
import { getKernelSession } from '@inth/sdk/session';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import { BROWSER } from 'esm-env';
import { getContext, setContext } from 'svelte';

import type {
	ConsentContextValue,
	ConsentControllerOptions,
	ConsentManagerState,
	SaveType,
} from './consent-context.model';
import { sessionSurface } from './session-binding';
import { resolveSessionOptOut } from './session-opt-out.model';

const CONSENT_CONTEXT_KEY = Symbol('inth-v3-consent');
const surfaceActionTokens = new WeakMap<ConsentKernel, number>();

const bumpSurfaceToken = (kernel: ConsentKernel): number => {
	const next = (surfaceActionTokens.get(kernel) ?? 0) + 1;
	surfaceActionTokens.set(kernel, next);
	return next;
};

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
			const current = toActiveUI(getSnapshotLocal().activeUI);
			if (
				!BROWSER &&
				current === 'none' &&
				options.getIAB()?.config.enabled === true &&
				sessionState()?.envelope?.firstLayer === 'choice'
			) {
				return 'banner';
			}
			return current;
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
		async requestOptOut(context?: { uiSource?: SaveUISource }) {
			const kernel = getKernel();
			const before = kernel.getSnapshot();
			if (before.externalPermissions !== undefined) {
				showConsentSurface(kernel, 'dialog');
				return { ok: false, reason: 'not-available' };
			}
			const session = getKernelSession(kernel);
			const available =
				session?.policy !== null &&
				session?.policy !== undefined &&
				session.policy.rights.length > 0;
			if (!available) {
				showConsentSurface(kernel, 'dialog');
				return kernel.commands.optOut(context);
			}
			const result = await kernel.commands.optOut(context);
			if (!result.ok && result.reason === 'not-available') {
				showConsentSurface(kernel, 'dialog');
			} else if (result.ok && before.activeUI === 'dialog') {
				showConsentSurface(kernel, 'none');
			}
			return result;
		},
		get optOutState() {
			const snapshot = getSnapshotLocal();
			return resolveSessionOptOut(getKernelSession(getKernel()), snapshot);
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
			if (isSessionIAB(snapshot) || options.getIAB()?.config.enabled === true) {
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
			if (isSessionIAB(snapshot) || options.getIAB()?.config.enabled === true) {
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

		get explicitChoice() {
			return getSnapshotLocal().explicitChoice;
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
		get noticeDismissal() {
			return getSnapshotLocal().noticeDismissal;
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
			const beforeUI = kernel.getSnapshot().activeUI;
			const wasOpen = beforeUI === 'banner' || beforeUI === 'dialog';
			const token = bumpSurfaceToken(kernel);
			const restoreIfStillClosed = () => {
				if (
					wasOpen &&
					surfaceActionTokens.get(kernel) === token &&
					kernel.getSnapshot().activeUI === 'none'
				) {
					if (beforeUI === 'banner') {
						options.getSessionStore()?.controller.showBanner();
					}
					showConsentSurface(kernel, beforeUI);
				}
			};
			let input: 'all' | 'none' | undefined;
			if (type === 'all') {
				input = 'all';
			} else if (type === 'necessary') {
				input = 'none';
			}
			if (wasOpen) {
				options.getSessionStore()?.controller.hideBanner();
				showConsentSurface(kernel, 'none');
			}
			if (input) {
				try {
					const result = await kernel.commands.save(input);
					if (!result.ok) {
						restoreIfStillClosed();
						throw new Error('Unable to save preferences.');
					}
					options.getSessionStore()?.controller.hideBanner();
				} catch (error) {
					restoreIfStillClosed();
					throw error;
				}
				return;
			}
			const store = options.getSessionStore();
			if (store) {
				const surface = sessionSurface(store);
				const ok = await surface
					.actions('dialog')
					.as('custom-ui')
					.acted('save', {
						closeSettings: () => {
							if (surfaceActionTokens.get(kernel) === token) {
								showConsentSurface(kernel, 'none');
							}
						},
						openSettings: () => surface.host.openSettings(),
					});
				if (!ok) {
					restoreIfStillClosed();
					throw new Error('Unable to save preferences.');
				}
			}
		},
		setActiveUI(ui: ActiveUI) {
			const kernel = getKernel();
			bumpSurfaceToken(kernel);
			showConsentSurface(kernel, ui as KernelActiveUI);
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
