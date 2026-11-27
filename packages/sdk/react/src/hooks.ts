/**
 * Every selector hook uses `useSyncExternalStore` to subscribe to the
 * policies session kernel (and `IABContext` for IAB TCF selectors).
 * Hydration reads the server snapshot (seeded from server first paint when
 * provided). After hydration, consumers read live session state.
 */

import type {
	AllConsentNames,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	ExperimentAssignment,
	KernelActiveUI,
	KernelBranding,
	KernelIABState,
	KernelModel,
	KernelOverrides,
	KernelTranslations,
	KernelUser,
	LocationResponse,
} from '@inth/sdk/engine';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import {
	useCallback,
	useContext,
	useMemo,
	useRef,
	useSyncExternalStore,
} from 'react';

import { ProviderServicesContext } from './context';
import { IABContext } from './context/iab-context';
import { useSessionSurface } from './context/session-surface-context';
import { useKernel } from './use-kernel';
import { useKernelSelector } from './use-kernel-selector';
import { useServerSnapshot } from './use-server-snapshot';

const EMPTY_CATEGORIES: readonly AllConsentNames[] = Object.freeze([]);
const ALL_PURPOSES = new Set<string>([
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
]);

const isSessionIAB = (snap: ConsentSnapshot): boolean =>
	snap.policy?.adapters?.some((adapter) => adapter.kind === 'iab-tcf') === true;

const getServerIAB = (): Readonly<KernelIABState> | null => null;

const useSessionIABState = (): Readonly<KernelIABState> | null => {
	const kernel = useKernel();
	const iabContext = useContext(IABContext);
	const handle = iabContext?.handle ?? null;
	const subscribe = useCallback(
		(listener: () => void) => {
			const unsubHandle = handle?.subscribe?.(listener);
			const unsubKernel = kernel.subscribe(listener);
			return () => {
				unsubHandle?.();
				unsubKernel();
			};
		},
		[handle, kernel]
	);
	const cachedRef = useRef<Readonly<KernelIABState> | null>(null);
	const getSnapshot = useCallback((): Readonly<KernelIABState> | null => {
		const next = handle?.getState?.() ?? null;
		const prev = cachedRef.current;
		if (
			prev &&
			next &&
			prev.enabled === next.enabled &&
			prev.cmpId === next.cmpId &&
			prev.gvl === next.gvl &&
			prev.tcString === next.tcString &&
			prev.purposeConsents === next.purposeConsents &&
			prev.purposeLegitimateInterests === next.purposeLegitimateInterests &&
			prev.vendorConsents === next.vendorConsents &&
			prev.vendorLegitimateInterests === next.vendorLegitimateInterests &&
			prev.specialFeatureOptIns === next.specialFeatureOptIns &&
			prev.adTechProviders === next.adTechProviders &&
			prev.adTechProviderConsents === next.adTechProviderConsents
		) {
			return prev;
		}
		cachedRef.current = next;
		return next;
	}, [handle]);

	return useSyncExternalStore(subscribe, getSnapshot, getServerIAB);
};

/**
 * Full snapshot accessor. Escape hatch for consumers that genuinely need
 * multiple slices. Prefer narrow hooks for re-render isolation.
 */
export const useSnapshot = function useSnapshot(): ConsentSnapshot {
	const kernel = useKernel();
	const serverSnapshot = useServerSnapshot(kernel);
	return useSyncExternalStore(
		(listener) => kernel.subscribe(listener),
		() => kernel.getSnapshot(),
		serverSnapshot as () => ConsentSnapshot
	);
};

/**
 * Effective permission for one category/purpose from the session's gates.
 * Re-renders only when that permission changes.
 */
export const useConsent = function useConsent(
	category: AllConsentNames
): boolean {
	return useKernelSelector((snap) => snap.effectivePermissions[category]);
};

/**
 * Effective permissions for all categories/purposes from the session's gates.
 * Use `useExplicitChoice` for recorded choices. Re-renders when permissions
 * change.
 */
export const useConsents = function useConsents(): Readonly<ConsentState> {
	return useKernelSelector((snap) => snap.effectivePermissions);
};

/**
 * Current overrides (country, region, language, GPC).
 */
export const useOverrides = function useOverrides(): Readonly<KernelOverrides> {
	return useKernelSelector((snap) => snap.overrides);
};

/**
 * Identified user or null.
 */
export const useUser = function useUser(): Readonly<KernelUser> | null {
	return useKernelSelector((snap) => snap.user);
};

/** Geographic context resolved by the policies session, or null before init. */
export const useLocation =
	function useLocation(): Readonly<LocationResponse> | null {
		const surface = useSessionSurface();
		const territory = (
			surface?.session.view as
				| { resolution?: { place?: { territory?: string | null } } }
				| null
				| undefined
		)?.resolution?.place?.territory;
		return useMemo(() => {
			if (!territory) {
				return null;
			}
			const dash = territory.indexOf('-');
			return dash > 0
				? {
						countryCode: territory.slice(0, dash),
						regionCode: territory.slice(dash + 1),
					}
				: { countryCode: territory, regionCode: null };
		}, [territory]);
	};

/** Active translation bundle or null. */
export const useTranslations =
	function useTranslations(): Readonly<KernelTranslations> | null {
		return useKernelSelector((snap) => snap.translations);
	};

/** Active branding identifier. */
export const useBranding = function useBranding(): KernelBranding {
	return useKernelSelector((snap) => snap.branding);
};

/**
 * Whether the policies session holds a resolved policy (or server first paint).
 */
export const useHasConsentPolicy = function useHasConsentPolicy(): boolean {
	return useKernelSelector((snap) => snap.policy !== null);
};

/**
 * Whether any prebuilt consent surface has something to show on the policies
 * session: a policy is resolved and either a first layer is owed or the
 * envelope offers settings/rights controls.
 */
export const useHasConsentUI = function useHasConsentUI(): boolean {
	const surface = useSessionSurface();
	const kernelHas = useKernelSelector(
		(snap) =>
			snap.externalPermissions === undefined &&
			snap.policy !== null &&
			snap.firstLayer !== 'none'
	);
	if (surface) {
		return (
			surface.banner !== null ||
			surface.settings !== null ||
			surface.rightEntries.length > 0 ||
			surface.rowViews.length > 0
		);
	}
	return kernelHas;
};

/** Whether Inth or an external CMP offers a preferences control. */
export const useHasConsentPreferences =
	function useHasConsentPreferences(): boolean {
		const surface = useSessionSurface();
		const external = useKernelSelector(
			(snap) => snap.externalPermissions !== undefined
		);
		const hasUI = useHasConsentUI();
		if (external) {
			return true;
		}
		if (surface) {
			return (
				surface.settings !== null ||
				surface.rightEntries.length > 0 ||
				surface.rowViews.length > 0
			);
		}
		return hasUI;
	};

/**
 * Active model on the policies session: `'iab'` when the policy includes the
 * `iab-tcf` adapter, `'policy-packs'` when a policy is resolved, or `null`
 * before a policy arrives.
 */
export const useModel = function useModel(): KernelModel | null {
	return useKernelSelector((snap) => {
		if (snap.policy === null) {
			return null;
		}
		return isSessionIAB(snap) ? 'iab' : 'policy-packs';
	});
};

/** Which UI surface to render (`'none'` / `'banner'` / `'dialog'`). */
export const useActiveUI = function useActiveUI(): KernelActiveUI {
	return useKernelSelector((snap) => snap.activeUI);
};

/** Distinct purposes declared by the resolved policy's operations. */
export const usePolicyCategories =
	function usePolicyCategories(): readonly AllConsentNames[] {
		const policy = useKernelSelector((snap) => snap.policy);
		return useMemo(() => {
			if (!policy) {
				return EMPTY_CATEGORIES;
			}
			const found = new Set<AllConsentNames>();
			for (const op of policy.operations) {
				for (const purpose of op.purposes) {
					if (ALL_PURPOSES.has(purpose)) {
						found.add(purpose as AllConsentNames);
					}
				}
			}
			return found.size > 0 ? [...found] : EMPTY_CATEGORIES;
		}, [policy]);
	};

/** Full IAB state slice from `IABProvider` (`null` when IAB is not mounted/active). */
export const useIABSnapshot =
	function useIABSnapshot(): Readonly<KernelIABState> | null {
		return useSessionIABState();
	};

/** Is IAB active? */
export const useIABEnabled = function useIABEnabled(): boolean {
	return useSessionIABState()?.enabled ?? false;
};

/** The preference centre's consent selection for one IAB vendor. */
export const useVendorConsent = function useVendorConsent(
	vendorId: string | number
): boolean {
	const key = String(vendorId);
	return useSessionIABState()?.vendorConsents[key] ?? false;
};

/** The preference centre's consent selection for one IAB purpose (1-11). */
export const usePurposeConsent = function usePurposeConsent(
	purposeId: number
): boolean {
	return useSessionIABState()?.purposeConsents[purposeId] ?? false;
};

/** The preference centre's opt-in selection for one special feature (1 or 2). */
export const useSpecialFeatureOptIn = function useSpecialFeatureOptIn(
	featureId: number
): boolean {
	return useSessionIABState()?.specialFeatureOptIns[featureId] ?? false;
};

/** Latest TCF string. `null` until the IAB module encodes one. */
export const useTCString = function useTCString(): string | null {
	return useSessionIABState()?.tcString ?? null;
};

/** Register categories used by scripts, frames, or other integrations. */
export const useRegisterConsentCategories =
	function useRegisterConsentCategories() {
		return useKernel().set.registerConsentCategories;
	};

// -- Action hooks -----------------------------------------------------------

/**
 * Sync mutation: apply overrides (country, region, language, GPC).
 */
export const useSetOverrides = function useSetOverrides(): (
	input: KernelOverrides
) => void {
	const kernel = useKernel();
	return kernel.set.overrides;
};

/**
 * Switch the consent language and load its wording from the policies session.
 */
export const useSetLanguage = function useSetLanguage(): (
	code: string
) => void {
	const kernel = useKernel();
	const services = useContext(ProviderServicesContext);
	return useCallback(
		(code: string) => {
			if (services) {
				services.setLanguage(code);
				return;
			}
			if (code === kernel.getSnapshot().overrides.language) {
				return;
			}
			kernel.set.language(code);
		},
		[kernel, services]
	);
};

/**
 * Sync mutation: set the active UI surface (banner/dialog/none).
 */
export const useSetActiveUI = function useSetActiveUI(): (
	ui: KernelActiveUI
) => void {
	const kernel = useKernel();
	return useCallback(
		(ui: KernelActiveUI) => showConsentSurface(kernel, ui),
		[kernel]
	);
};

/**
 * Async command: persist current or given consents through the policies session.
 */
export const useSaveConsents =
	function useSaveConsents(): ConsentKernel['commands']['save'] {
		const kernel = useKernel();
		return kernel.commands.save;
	};

/**
 * Subscribe to consent changes. The callback receives the effective permissions
 * whenever gates change.
 */
export const useSubscribeToConsentChanges =
	function useSubscribeToConsentChanges(): (
		listener: (state: ConsentState) => void
	) => () => void {
		const kernel = useKernel();
		return useCallback(
			(listener: (state: ConsentState) => void) =>
				kernel.events.on('permissions:changed', ({ snapshot }) =>
					listener(snapshot.effectivePermissions)
				),
			[kernel]
		);
	};

/**
 * Async command: identify a user (`{ externalId, identityToken }`).
 */
export const useIdentify =
	function useIdentify(): ConsentKernel['commands']['identify'] {
		const kernel = useKernel();
		return kernel.commands.identify;
	};

/**
 * Async command: run the kernel's `init()` through the policies session.
 */
export const useInit = function useInit(): ConsentKernel['commands']['init'] {
	const kernel = useKernel();
	return kernel.commands.init;
};

/**
 * The visitor's recorded choice from the policies session, or `null` until
 * the visitor acts (defaults and browser signals such as Global Privacy
 * Control leave this `null`).
 */
export const useExplicitChoice =
	function useExplicitChoice(): ConsentSnapshot['explicitChoice'] {
		return useKernelSelector((snapshot) => snapshot.explicitChoice);
	};

/** Read effectivePermissions from the session kernel. */
export const useEffectivePermissions =
	function useEffectivePermissions(): ConsentSnapshot['effectivePermissions'] {
		return useKernelSelector((snapshot) => snapshot.effectivePermissions);
	};

/** Read promptRequirement from the session kernel (derived from `firstLayer`). */
export const usePromptRequirement =
	function usePromptRequirement(): ConsentSnapshot['promptRequirement'] {
		return useKernelSelector((snapshot) => snapshot.promptRequirement);
	};

/**
 * The stored record that the visitor dismissed a notice (`dismissedAt` and
 * notice version fingerprint), or `null` until a notice is dismissed.
 */
export const useNoticeDismissal =
	function useNoticeDismissal(): ConsentSnapshot['noticeDismissal'] {
		return useKernelSelector((snapshot) => snapshot.noticeDismissal);
	};

/** Read privacySignals from the session kernel. */
export const usePrivacySignals =
	function usePrivacySignals(): ConsentSnapshot['privacySignals'] {
		return useKernelSelector((snapshot) => snapshot.privacySignals);
	};

/** Read restrictions from the session kernel (derived from session gates). */
export const useRestrictions =
	function useRestrictions(): ConsentSnapshot['restrictions'] {
		return useKernelSelector((snapshot) => snapshot.restrictions);
	};

/** Dismiss the current notice without recording a category choice. */
export const useDismissNotice =
	function useDismissNotice(): ConsentKernel['commands']['dismissNotice'] {
		return useKernel().commands.dismissNotice;
	};

/**
 * The presentation experiment arm this visitor runs, or `null` when none.
 */
export const useExperiment =
	function useExperiment(): Readonly<ExperimentAssignment> | null {
		return useKernelSelector((snapshot) => snapshot.experiment);
	};

export { useOptOut } from './hooks/use-opt-out';
export { useOptOutState } from './hooks/use-opt-out-state';
export {
	usePreferencesPresentation,
	usePromptPresentation,
	useResolvedPresentation,
	useResolvedTheme,
} from './hooks/use-resolved-presentation';
export { useHas } from './hooks/use-has';
export { useVendorAllowed } from './hooks/use-vendor-allowed';
export {
	type SessionControl,
	useConsentSession,
	useControl,
	useEnvelope,
	useFirstLayer,
	useText,
} from './session/hooks';
