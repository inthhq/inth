import type {
	ActiveUI,
	AllConsentNames,
	ConsentExperiment,
	ConsentKernel,
	ConsentPresentation,
	ConsentSnapshot,
	ConsentState,
	ConsentType,
	ExperimentAssignment,
	HasCondition,
	HasTarget,
	KernelIABState,
	Model,
	OptOutResult,
	OptOutState,
	ResolvedConsentPresentation,
	SaveUISource,
} from '@inth/sdk/engine';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import type { CompleteTranslations } from '@inth/sdk/translations';
import type { Theme, UIOptions } from '@inth/sdk/ui/theme';

import type { ConsentManagerOptions } from './manager-options.model';
import type { SessionStore } from './session-binding';
import type { DialogPreload } from './warm-dialog';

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

export interface ConsentManagerState extends Pick<
	ConsentSnapshot,
	| 'explicitChoice'
	| 'effectivePermissions'
	| 'firstLayer'
	| 'gates'
	| 'policy'
	| 'session'
	| 'wording'
	| 'signals'
	| 'promptRequirement'
	| 'noticeDismissal'
	| 'privacySignals'
	| 'restrictions'
	| 'nextDeadline'
	| 'subject'
	| 'evaluatedAt'
	| 'policyPending'
	| 'overrides'
	| 'revision'
	| 'translations'
	| 'user'
> {
	activeUI: ActiveUI;
	branding: ConsentSnapshot['branding'];
	/** The configured presentation with the assigned experiment arm merged over it. */
	presentation?: ConsentPresentation;
	/** The presentation experiment arm this visitor runs, or `null`. */
	experiment: Readonly<ExperimentAssignment> | null;
	/** The configured theme with the assigned experiment arm's theme merged over it. */
	theme?: Theme;
	consentCategories: AllConsentNames[];
	consentTypes: ConsentType[];
	iab: SvelteIABState | null;
	manager: null;
	model: Model;
	/** Whether the policies session has resolved a policy for this visitor. */
	hasPolicy: boolean;
	/** Whether the resolved policy owes any consent UI (banner, settings, rights, or IAB TCF). */
	hasConsentUI: boolean;
	/** Whether Inth or an external CMP offers a preferences control. */
	hasConsentPreferences: boolean;
	/** Merged opt-out display state and receipt derived from the policies session. */
	readonly optOutState: OptOutState;
	legalLinks: ConsentManagerOptions['legalLinks'];
	/**
	 * Stock fallback translations for auxiliary chrome (e.g. IAB UI, DevTools).
	 * Banner, dialog, and rights copy come from the policy session's wording.
	 */
	copy: CompleteTranslations;
	getDisplayedConsents: () => ConsentType[];
	/**
	 * Whether a purpose, a service or one of a service's operations may run:
	 * the session's one `has()`.
	 */
	has: (target: HasTarget | HasCondition<AllConsentNames>) => boolean;
	/**
	 * Whether one service/vendor may load (`has({ service: vendorId })`).
	 */
	isVendorAllowed: (vendorId: string) => boolean;
	dismissNotice: () => Promise<unknown>;
	/**
	 * Exercise the policy's opt-out right or open the preference dialog when
	 * no direct opt-out is available.
	 */
	requestOptOut: (context?: {
		uiSource?: SaveUISource;
	}) => Promise<OptOutResult>;
	saveConsents: (type: SaveType) => Promise<void>;
	setActiveUI: (ui: ActiveUI, options?: { force?: boolean }) => void;
	setLanguage: (code: string) => void;
	subscribeToConsentChanges: (
		listener: (state: ConsentState) => void
	) => () => void;
}

export interface ConsentContextValue {
	readonly clearRecords: () => void;
	/** Explicitly selected IAB preference centre tab, or `null` before any selection. */
	readonly explicitIABTab?: 'purposes' | 'vendors' | null;
	/** The host's raw `presentation` option, before any experiment arm is applied. */
	readonly hostPresentation?: ConsentPresentation;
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
	getSessionStore: () => SessionStore | null;
	getIAB: () => SvelteIABState | null;
	getExplicitIABTab?: () => 'purposes' | 'vendors' | null;
	getConsentCategories: () => AllConsentNames[];
	getLegalLinks: () => ConsentManagerOptions['legalLinks'];
	getPresentation: () => ConsentPresentation | undefined;
	getExperiment?: () => ConsentExperiment | undefined;
	getTheme?: () => Theme | undefined;
	/** See {@link ConsentContextValue.runtime}. */
	runtime: ConsentRuntime;
}

export interface HeadlessConsentSurfaceState extends ResolvedConsentPresentation {
	isVisible: boolean;
}
