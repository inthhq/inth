import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	computed,
	CSP_NONCE,
	DestroyRef,
	effect,
	ErrorHandler,
	inject,
	Injectable,
	InjectionToken,
	Injector,
	PendingTasks,
	PLATFORM_ID,
	signal,
	TransferState,
	untracked,
} from '@angular/core';
import type { Signal, WritableSignal } from '@angular/core';
import type {
	ActiveUI,
	AllConsentNames,
	ConsentKernel,
	ConsentPresentation,
	ConsentSnapshot,
	ConsentState,
	ConsentType,
	ExperimentAssignment,
	HasCondition,
	HasTarget,
	KernelActiveUI,
	KernelIABState,
	LocationResponse,
	OptOutResult,
	OptOutState,
	ResolvedVendor,
	SaveUISource,
	VendorChoice,
} from '@inth/sdk/engine';
import { hasIn } from '@inth/sdk/engine';
import type { IABHandle } from '@inth/sdk/iab';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	displayedConsentTypes,
	getKernelSession,
	resolveSessionDeclaredVendors,
	resolveSessionLocation,
	resolveSessionOptOut,
	resolveSessionVendorChoice,
} from '@inth/sdk/session';
import type {
	ClientPolicy,
	SessionGateResult,
	SessionView,
} from '@inth/sdk/session';
import {
	hasOptOutConfirmationHost,
	isOptOutConfirmationOpen,
	optOutConsentSurface,
	showConsentSurface,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import {
	applyExperimentAssignment,
	applyExperimentTheme,
	IABUnavailableError,
	iabSurfaceActions,
	resolveSurfaceTranslations,
} from '@inth/sdk/surface-state';
import type { CompleteTranslations } from '@inth/sdk/translations';
import { mergePolicyAppearanceTheme } from '@inth/sdk/ui/theme';
import type { PolicyAppearance, Theme } from '@inth/sdk/ui/theme';

import { BOOT_STATE_KEY } from './deferred/boot-state-key';
import type { ConsentBoot } from './deferred/consent-boot.model';
import {
	createDeferredRuntime,
	loadEngineChunk,
} from './deferred/create-deferred-runtime';
import type {
	DeferredRuntime,
	EngineFactory,
} from './deferred/create-deferred-runtime';
import type * as EngineModule from './deferred/create-engine';
import { INTH_OPTIONS } from './inth-options';
import type { InthResolvedOptions, InthSharedOptions } from './inth-options';
import { isIABConfigured } from './lazy-create-iab';
import { SERVER_STATE_GATE, SERVER_STATE_KEY } from './server-state-gate';
import { assertRemovedOptionsAbsent } from './session-contract';
import {
	bootServerHandoff,
	firstPaintToSnapshot,
	hasInFirstPaint,
} from './session-first-paint';
import type { SessionFirstPaintBoot } from './session-first-paint';

/** Explicit session save hook used when `provideConsentSession()` overrides the session. */
interface LegacySessionSave {
	saveLegacy: (type: SaveType) => Promise<void>;
}

/**
 * Explicit session save override when `provideConsentSession()` is used.
 *
 * @internal
 */
export const LEGACY_SESSION_SAVE = new InjectionToken<LegacySessionSave>(
	'INTH_LEGACY_SESSION_SAVE'
);

/**
 * Loads the consent engine's chunk. Each call imports it again so retries
 * recover after a failed download. Provide another to test a failed load.
 *
 * @internal
 */
export const CONSENT_ENGINE_MODULE = new InjectionToken<
	() => Promise<typeof EngineModule>
>('INTH_CONSENT_ENGINE_MODULE', {
	factory: () => loadEngineChunk,
});

/** What `saveConsents` records. */
export type SaveType = 'all' | 'custom' | 'necessary';

/**
 * The IAB TCF state the surfaces render: the session TCF store's state with
 * the actions of the lazily loaded `createSessionIAB` handle.
 */
export interface AngularIABState extends KernelIABState {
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

/**
 * The preference draft: choices staged on `ConsentManager` before
 * `saveConsents('custom')` or `draft.save()` commits them to the session.
 */
export interface ConsentDraftState {
	/** Staged value per category. */
	readonly values: Signal<Partial<ConsentState>>;
	/** Staged granted flag per vendor/service. */
	readonly vendors: Signal<Readonly<Record<string, boolean>>>;
	/** Whether the policy changed since choices were staged. */
	readonly isStale: Signal<boolean>;
	/** Stage one category. */
	set: (name: AllConsentNames, value: boolean) => void;
	/** Stage one vendor/service grant. */
	setVendor: (vendorId: string, granted: boolean) => void;
	/** Drop every staged edit. */
	reset: () => void;
	/** Record the staged choices on the session. */
	save: (categories?: readonly AllConsentNames[]) => Promise<void>;
}

const noop = () => {
	/* nothing to stop yet */
};

/**
 * The consent state of the application, as signals, and the verbs that
 * change it.
 *
 * Provided by `provideInth()`. Runs the Inth policies session via
 * `createSessionRuntimeWith`. Every readable field is a `Signal`, so it
 * works in templates, `computed()` and `effect()`; every verb is a method.
 *
 * @example
 * ```ts
 * @Component({
 *   selector: 'app-analytics-status',
 *   changeDetection: ChangeDetectionStrategy.OnPush,
 *   template: `@if (measurement()) { Analytics on } @else { Analytics off }`,
 * })
 * export class AnalyticsStatus {
 *   readonly #consent = inject(ConsentManager);
 *   protected readonly measurement = computed(() =>
 *     this.#consent.has('measurement')
 *   );
 * }
 * ```
 */
@Injectable()
export class ConsentManager {
	readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
	readonly #options = signal<InthResolvedOptions>({});
	readonly #firstPaint = signal<SessionFirstPaintBoot | null>(null);
	readonly #owned: DeferredRuntime | undefined;
	readonly #kernel: WritableSignal<ConsentKernel>;
	readonly #snapshot: WritableSignal<ConsentSnapshot>;
	readonly #iabHandle = signal<IABHandle | null>(null);
	readonly #iabTab = signal<'purposes' | 'vendors' | null>(null);
	readonly #stagedValues = signal<Partial<ConsentState>>({});
	readonly #stagedVendors = signal<Readonly<Record<string, boolean>>>({});
	readonly #stagedPolicyHash = signal<string | null>(null);
	readonly #consentListeners = new Set<(state: ConsentState) => void>();
	readonly #injector = inject(Injector);
	readonly #optOutConfirmationOpen = signal(false);
	readonly #hasStandaloneOptOutConfirmation = signal(false);
	#unsubscribeKernel: () => void = noop;
	#unsubscribeOptOutConfirmation: () => void = noop;
	#saveToken: symbol | null = null;

	/** The runtime this manager renders, owned or handed in. */
	readonly runtime: ConsentRuntime;

	/**
	 * The options the provider was given, minus `runtime`, as changed by
	 * {@link ConsentManager.updateOptions}.
	 */
	readonly options: Signal<InthResolvedOptions> = this.#options.asReadonly();

	/** Server first paint boot from `TransferState`, if present. @internal */
	readonly ɵfirstPaint: Signal<SessionFirstPaintBoot | null> =
		this.#firstPaint.asReadonly();

	/** Explicitly selected IAB preference centre tab, or `null` before any selection. @internal */
	readonly ɵexplicitIabTab: Signal<'purposes' | 'vendors' | null> =
		this.#iabTab.asReadonly();

	/** The rendered session kernel. */
	readonly kernel: Signal<ConsentKernel>;

	/** The latest snapshot from the session kernel (or first paint before it attaches). */
	readonly snapshot: Signal<ConsentSnapshot>;

	/** Which consent surface is open. */
	readonly activeUI: Signal<ActiveUI>;
	/** Attribution the surfaces show. */
	readonly branding: Signal<ConsentSnapshot['branding']>;
	/** Displayed consent categories. */
	readonly consentCategories: Signal<AllConsentNames[]>;
	/** Metadata for {@link ConsentManager.consentCategories}. */
	readonly consentTypes: Signal<ConsentType[]>;
	/** The configured presentation with the assigned experiment arm merged over it. */
	readonly presentation: Signal<ConsentPresentation | undefined>;
	/** The presentation experiment arm this visitor runs, or `null`. */
	readonly experiment: Signal<Readonly<ExperimentAssignment> | null>;
	/** The configured theme with the assigned experiment arm's theme merged over it. */
	readonly theme: Signal<Theme | undefined>;
	/** The resolved policies session policy, or `null` while pending. */
	readonly policy: Signal<Readonly<ClientPolicy> | null>;
	/** The policies session view metadata (status, firstLayer, revision), or `null`. */
	readonly session: Signal<Readonly<SessionView> | null>;
	/** What the policy's first layer owes: `'none'`, `'notice'`, or `'choice'`. */
	readonly firstLayer: Signal<'none' | 'notice' | 'choice'>;
	/** Per-operation gates evaluated by the policies session. */
	readonly gates: Signal<ReadonlyMap<string, SessionGateResult>>;
	/** Signal observations (`{ gpc }`) in effect on the session. */
	readonly signals: Signal<ConsentSnapshot['signals']>;
	/** The policy pack's resolved wording payload, or `null`. */
	readonly wording: Signal<ConsentSnapshot['wording']>;
	/** Whether the resolved policy includes the IAB TCF adapter. */
	readonly isIabPolicy: Signal<boolean>;
	/** Whether IAB TCF is both required by the resolved policy and configured on the provider. */
	readonly isIabActive: Signal<boolean>;
	/** Whether a policy is resolved (or external permissions are active). */
	readonly hasPolicy: Signal<boolean>;
	/** Whether the resolved policy owes or offers any consent UI. */
	readonly hasConsentUi: Signal<boolean>;
	/** Whether Inth or an external CMP offers a preferences control. */
	readonly hasConsentPreferences: Signal<boolean>;
	/** The provider's `legalLinks` option. */
	readonly legalLinks: Signal<InthSharedOptions['legalLinks']>;
	/** Fallback UI copy bundle (used by IAB/gate/branding helpers). */
	readonly copy: Signal<CompleteTranslations>;
	/** The IAB TCF state from `createSessionIAB`, or `null` without IAB. */
	readonly iab: Signal<AngularIABState | null>;
	/**
	 * Whether the resolved policy requires IAB TCF and `iab` is not configured.
	 */
	readonly iabUnavailable: Signal<boolean>;
	readonly draft: ConsentDraftState;
	/** Staged values of the draft. Same as `draft.values`. */
	readonly selectedConsents: Signal<Partial<ConsentState>>;
	/** Staged values of the draft. Same as `draft.values`. */
	readonly selectedConsentTypes: Signal<Partial<ConsentState>>;
	/** Staged vendor grants of the draft. Same as `draft.vendors`. */
	readonly selectedVendors: Signal<Readonly<Record<string, boolean>>>;

	/**
	 * The visitor's recorded choice from the policies session, or `null` until
	 * the visitor acts (defaults and browser signals such as Global Privacy
	 * Control leave this `null`).
	 */
	readonly explicitChoice: Signal<ConsentSnapshot['explicitChoice']>;
	/** What each purpose is allowed to do now (`effectivePermissions[p]`). */
	readonly effectivePermissions: Signal<
		ConsentSnapshot['effectivePermissions']
	>;
	/**
	 * The stored record that the visitor dismissed a notice (`dismissedAt` and
	 * notice version fingerprint), or `null` until a notice is dismissed.
	 */
	readonly noticeDismissal: Signal<ConsentSnapshot['noticeDismissal']>;
	/** Merged opt-out display state and receipt derived from the policies session. */
	readonly optOutState: Signal<OptOutState>;
	/** Whether the post-opt-out confirmation view is currently open. */
	readonly optOutConfirmationOpen: Signal<boolean> =
		this.#optOutConfirmationOpen.asReadonly();
	/** Whether a standalone `<inth-opt-out-confirmation>` host is mounted. @internal */
	readonly ɵhasStandaloneOptOutConfirmation: Signal<boolean> =
		this.#hasStandaloneOptOutConfirmation.asReadonly();
	/** GPC and other privacy signals. */
	readonly privacySignals: Signal<ConsentSnapshot['privacySignals']>;
	/** Restrictions the policy applies. */
	readonly restrictions: Signal<ConsentSnapshot['restrictions']>;
	/** When the state next changes on its own. */
	readonly nextDeadline: Signal<ConsentSnapshot['nextDeadline']>;
	readonly subject: Signal<ConsentSnapshot['subject']>;
	/** The clock the snapshot was evaluated at. */
	readonly evaluatedAt: Signal<ConsentSnapshot['evaluatedAt']>;
	/** Whether a policy is still being resolved. */
	readonly policyPending: Signal<ConsentSnapshot['policyPending']>;
	/** The visitor's resolved location (`{ countryCode, regionCode }`), or `null`. */
	readonly location: Signal<Readonly<LocationResponse> | null>;
	/** Overrides in effect. */
	readonly overrides: Signal<ConsentSnapshot['overrides']>;
	readonly revision: Signal<ConsentSnapshot['revision']>;
	readonly translations: Signal<ConsentSnapshot['translations']>;
	readonly user: Signal<ConsentSnapshot['user']>;
	/** Declared non-IAB vendors derived from the policies session's services. */
	readonly vendors: Signal<ConsentSnapshot['vendors']>;
	/** Explicit per-service vendor denials derived from the policies session, or `null`. */
	readonly vendorChoice: Signal<Readonly<VendorChoice> | null>;

	/** The consent engine's own kernel, once attached. @internal */
	readonly ɵengine: Signal<ConsentKernel | null>;
	/** Whether the first engine load has settled, attached or failed. @internal */
	readonly ɵengineSettled: Signal<boolean>;

	constructor() {
		const destroyRef = inject(DestroyRef);
		const errorHandler = inject(ErrorHandler);
		const { runtime: external, ...given } = inject(INTH_OPTIONS);
		assertRemovedOptionsAbsent(given);

		const transferState = inject(TransferState);
		const cspNonce = inject(CSP_NONCE, { optional: true });
		const options: InthResolvedOptions =
			cspNonce && given.nonce === undefined
				? { ...(given as InthResolvedOptions), nonce: cspNonce }
				: (given as InthResolvedOptions);
		this.#options.set(options);

		const storedBoot = this.#browser
			? transferState.get(BOOT_STATE_KEY, null)
			: null;
		const serverState = transferState.get(SERVER_STATE_KEY, null);
		const initialFirstPaint = storedBoot?.fp ?? serverState ?? null;
		this.#firstPaint.set(initialFirstPaint);

		this.#owned =
			external === undefined
				? this.#createDeferred(
						options,
						transferState,
						storedBoot,
						initialFirstPaint
					)
				: undefined;
		const runtime = (external ?? this.#owned) as ConsentRuntime;
		this.runtime = runtime;
		if (external && options.consentCategories) {
			external.setConsentCategories(options.consentCategories);
		}

		this.#kernel = signal(runtime.kernel);
		this.#snapshot = signal(runtime.kernel.getSnapshot());
		if (!this.#browser && this.#owned) {
			this.#prepareServerBoot(transferState, options);
		}
		this.#iabHandle.set(runtime.iab as IABHandle | null);
		this.#followIabStore(runtime.iab as IABHandle | null);
		this.kernel = this.#kernel.asReadonly();
		this.snapshot = this.#snapshot.asReadonly();

		const snapshot = this.#snapshot;
		const field = <Key extends keyof ConsentSnapshot>(key: Key) =>
			computed(() => snapshot()[key]);

		this.activeUI = computed(() => (snapshot().activeUI ?? 'none') as ActiveUI);
		this.branding = computed(() => snapshot().branding);
		this.consentCategories = computed(() => {
			snapshot();
			return runtime.consentCategories;
		});
		this.consentTypes = computed(() =>
			displayedConsentTypes(this.consentCategories())
		);
		this.presentation = computed(() =>
			applyExperimentAssignment(
				this.#options().presentation,
				runtime.experiment,
				snapshot().experiment
			)
		);
		this.experiment = computed(() => snapshot().experiment);
		this.policy = computed(
			() => (snapshot().policy as Readonly<ClientPolicy> | null) ?? null
		);
		this.theme = computed(() =>
			mergePolicyAppearanceTheme(
				applyExperimentTheme(
					this.#options().theme,
					runtime.experiment,
					snapshot().experiment
				),
				this.policy()?.appearance as PolicyAppearance | undefined
			)
		);
		this.session = computed(
			() => (snapshot().session as Readonly<SessionView> | null) ?? null
		);
		this.firstLayer = computed(() => snapshot().firstLayer ?? 'none');
		this.gates = computed(
			() =>
				(snapshot().gates as
					| ReadonlyMap<string, SessionGateResult>
					| undefined) ?? new Map<string, SessionGateResult>()
		);
		this.signals = computed(() => snapshot().signals);
		this.wording = computed(() => snapshot().wording);
		this.isIabPolicy = computed(
			() =>
				snapshot().policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true
		);
		this.isIabActive = computed(
			() =>
				this.isIabPolicy() &&
				(isIABConfigured(this.#options().iab) ||
					this.iab()?.config.enabled === true)
		);
		this.hasPolicy = computed(() => {
			const s = snapshot();
			return Boolean(s.policy) || s.externalPermissions !== undefined;
		});
		this.hasConsentUi = computed(() => {
			const s = snapshot();
			const policy = this.policy();
			if (s.externalPermissions !== undefined || !policy) {
				return false;
			}
			if (this.isIabPolicy() || (s.firstLayer ?? 'none') !== 'none') {
				return true;
			}
			if (policy.rights.length > 0) {
				return true;
			}
			return policy.operations.some(
				(op) =>
					!op.synthetic ||
					op.purposes.some((purpose) => purpose !== 'necessary')
			);
		});
		this.hasConsentPreferences = computed(() => {
			const s = snapshot();
			if (s.externalPermissions !== undefined) {
				return true;
			}
			return this.hasConsentUi();
		});
		this.legalLinks = computed(() => this.#options().legalLinks);
		this.copy = computed(() => resolveSurfaceTranslations(snapshot()));
		this.iab = computed(() => this.#projectIAB());
		this.iabUnavailable = computed(
			() =>
				this.#owned !== undefined &&
				!isIABConfigured(this.#options().iab) &&
				this.isIabPolicy()
		);

		this.draft = this.#createDraftState();
		this.selectedConsents = this.draft.values;
		this.selectedConsentTypes = this.draft.values;
		this.selectedVendors = this.draft.vendors;

		this.explicitChoice = field('explicitChoice');
		this.effectivePermissions = field('effectivePermissions');
		this.noticeDismissal = field('noticeDismissal');
		this.optOutState = computed(() => {
			const s = snapshot();
			const liveSession = getKernelSession(this.#kernel());
			return resolveSessionOptOut(liveSession, s);
		});
		this.privacySignals = field('privacySignals');
		this.restrictions = field('restrictions');
		this.nextDeadline = field('nextDeadline');
		this.subject = field('subject');
		this.evaluatedAt = field('evaluatedAt');
		this.policyPending = field('policyPending');
		this.location = computed(() => {
			const s = snapshot();
			const liveSession = getKernelSession(this.#kernel());
			const territory =
				liveSession?.view?.resolution.place.territory ??
				this.#firstPaint()?.init.resolution.place.territory;
			return resolveSessionLocation(territory, s.location);
		});
		this.overrides = field('overrides');
		this.revision = field('revision');
		this.translations = field('translations');
		this.user = field('user');
		this.vendors = computed(() => {
			const s = snapshot();
			const liveSession = getKernelSession(this.#kernel());
			const declared = resolveSessionDeclaredVendors(liveSession, s);
			if (declared.length === 0 && !s.vendors) {
				return null;
			}
			return Object.freeze({
				...(s.vendors ?? {}),
				declared,
			}) as ConsentSnapshot['vendors'];
		});
		this.vendorChoice = computed(() => {
			const s = snapshot();
			const liveSession = getKernelSession(this.#kernel());
			return resolveSessionVendorChoice(liveSession, s);
		});

		this.#follow(runtime.kernel);

		const engine = signal<ConsentKernel | null>(
			this.#owned ? null : runtime.kernel
		);
		const engineSettled = signal(!this.#owned);
		this.ɵengine = engine.asReadonly();
		this.ɵengineSettled = engineSettled.asReadonly();
		// oxlint-disable-next-line promise/prefer-await-to-then -- `ready` never rejects.
		void this.#owned?.ready.then(() => engineSettled.set(true));

		const unsubscribeRuntime = runtime.subscribe(() => {
			const attached = this.#owned?.engineKernel();
			if (attached && attached !== untracked(engine)) {
				engine.set(attached);
			}
			this.#iabHandle.set(runtime.iab as IABHandle | null);
			this.#followIabStore(runtime.iab as IABHandle | null);
			const { kernel } = runtime;
			if (kernel === untracked(this.#kernel)) {
				return;
			}
			this.#follow(kernel);
		});
		const owned = this.#owned;

		effect(() => {
			if (this.iabUnavailable()) {
				errorHandler.handleError(
					new IABUnavailableError(
						'`iab` is not set',
						'Set `iab` in provideInth() and render <inth-iab-consent-banner>'
					)
				);
			}
		});

		if (owned && this.#browser) {
			afterNextRender(() => {
				owned.start();
				this.#snapshot.set(untracked(this.#kernel).getSnapshot());
			});
		}

		destroyRef.onDestroy(() => {
			this.#unsubscribeIabStore?.();
			this.#unsubscribeIabStore = null;
			unsubscribeRuntime();
			this.#unsubscribeKernel();
			this.#unsubscribeOptOutConfirmation();
			owned?.dispose();
		});
	}

	/**
	 * Change the provider's options after bootstrap.
	 */
	updateOptions(patch: Partial<InthSharedOptions>): Promise<void> {
		assertRemovedOptionsAbsent(patch);
		const next = { ...this.#options(), ...patch };
		this.#options.set(next);
		if (this.#owned) {
			return this.#owned.update(next).catch(() => undefined);
		}
		if ('consentCategories' in patch) {
			this.runtime.setConsentCategories(patch.consentCategories);
		}
		return Promise.resolve();
	}

	/** Metadata for the categories the preference surfaces display. */
	getDisplayedConsents(): ConsentType[] {
		return this.consentTypes();
	}

	/**
	 * Presentable vendors listed under one category. Empty under an IAB policy.
	 */
	getDisplayedVendors(category: AllConsentNames): ResolvedVendor[] {
		if (this.isIabPolicy()) {
			return [];
		}
		const declared = this.vendors()?.declared ?? [];
		return declared.filter(
			(vendor) => vendor.presentable && vendor.category === category
		);
	}

	/**
	 * Whether a purpose, a service or one of a service's operations may
	 * run now. Reads the snapshot signal, so templates and `computed()`s update.
	 */
	has(target: HasTarget | HasCondition<AllConsentNames>): boolean {
		const snapshot = this.#snapshot();
		const fp = this.#firstPaint();
		if (
			!snapshot.policy &&
			snapshot.externalPermissions === undefined &&
			fp !== null
		) {
			return hasInFirstPaint(fp, target);
		}
		const liveSession = getKernelSession(untracked(this.#kernel));
		if (!liveSession && fp !== null && Boolean(snapshot.policy)) {
			return hasInFirstPaint(fp, target);
		}
		return hasIn(snapshot, target);
	}

	/**
	 * Whether one service/vendor may load (`has({ service: vendorId })`).
	 */
	isVendorAllowed(vendorId: string): boolean {
		return this.has({ service: vendorId });
	}

	/**
	 * Record that the visitor dismissed a notice.
	 */
	dismissNotice(context?: { actionAt?: number }): Promise<unknown> {
		return untracked(this.#kernel).commands.dismissNotice(context);
	}

	/**
	 * Exercise the policy's opt-out rights through the session. Under a policy
	 * without opt-out rights (or an external CMP), opens the preference dialog
	 * instead.
	 */
	requestOptOut(context?: { uiSource?: SaveUISource }): Promise<OptOutResult> {
		return optOutConsentSurface(untracked(this.#kernel), context);
	}

	/** Whether a save is currently in flight (keeps optimistic close). @internal */
	ɵisSaving(): boolean {
		return this.#saveToken !== null;
	}

	/**
	 * Record a choice through the policies session. Closes an open banner or
	 * dialog optimistically and restores it if the save is refused and no newer
	 * surface navigation occurred.
	 */
	async saveConsents(type: SaveType): Promise<void> {
		const legacySession = this.#injector.get(LEGACY_SESSION_SAVE, null);
		if (legacySession) {
			await legacySession.saveLegacy(type);
			return;
		}
		const kernel = untracked(this.#kernel);
		const beforeUI = kernel.getSnapshot().activeUI;
		const wasOpen = beforeUI === 'banner' || beforeUI === 'dialog';
		const token = Symbol('save');
		this.#saveToken = token;
		const unsubscribe = kernel.subscribe((snap) => {
			if (snap.activeUI !== 'none' && this.#saveToken === token) {
				this.#saveToken = null;
			}
		});
		if (wasOpen) {
			kernel.set.activeUI('none');
		}
		try {
			if (type === 'custom') {
				await this.draft.save(untracked(this.consentCategories));
				return;
			}
			const input = type === 'all' ? 'all' : 'none';
			const saveContext = wasOpen ? { uiSource: beforeUI } : undefined;
			const result = await kernel.commands.save(input, saveContext);
			if (!result.ok) {
				throw new Error('Unable to save preferences.');
			}
			this.draft.reset();
		} catch (error) {
			const shouldRestore =
				wasOpen &&
				this.#saveToken === token &&
				kernel.getSnapshot().activeUI === 'none';
			if (this.#saveToken === token) {
				this.#saveToken = null;
			}
			if (shouldRestore) {
				kernel.set.activeUI(beforeUI);
			}
			throw error;
		} finally {
			unsubscribe();
			if (this.#saveToken === token) {
				this.#saveToken = null;
			}
		}
	}

	/** Open or close a consent surface. */
	setActiveUI(ui: ActiveUI): void {
		showConsentSurface(untracked(this.#kernel), ui as KernelActiveUI);
	}

	/** Stage one category on the draft. Same as `draft.set`. */
	setConsent(name: AllConsentNames, value: boolean): void {
		this.draft.set(name, value);
	}

	/** Stage one category on the draft. Same as `draft.set`. */
	setSelectedConsent(name: AllConsentNames, value: boolean): void {
		this.draft.set(name, value);
	}

	/** Stage one vendor/service grant on the draft. */
	setSelectedVendor(vendorId: string, granted: boolean): void {
		this.draft.setVendor(vendorId, granted);
	}

	/** Show the consent copy in another language. */
	setLanguage(code: string): void {
		this.runtime.setLanguage(code);
	}

	/** Clear receipts, identity and persisted records. */
	clearRecords(): void {
		this.runtime.clearRecords();
	}

	/**
	 * Listen to the effective permissions changing.
	 */
	subscribeToConsentChanges(
		listener: (state: ConsentState) => void
	): () => void {
		const entry = (state: ConsentState) => listener(state);
		this.#consentListeners.add(entry);
		return () => {
			this.#consentListeners.delete(entry);
		};
	}

	#createDeferred(
		options: InthResolvedOptions,
		transferState: TransferState,
		storedBoot: ConsentBoot | null,
		initialFirstPaint: SessionFirstPaintBoot | null
	): DeferredRuntime {
		const read = () => untracked(this.#options);
		const importEngine = inject(CONSENT_ENGINE_MODULE);
		const handoff = bootServerHandoff(storedBoot?.fp ?? initialFirstPaint);
		const loadEngine = async (): Promise<EngineFactory> => {
			const engine = await importEngine();
			return () => engine.createEngine(read(), handoff);
		};
		const boot: ConsentBoot =
			storedBoot ?? (initialFirstPaint ? { fp: initialFirstPaint } : {});
		const deferred = createDeferredRuntime({ boot, loadEngine, options: read });

		if (this.#browser && !storedBoot) {
			deferred.load();
			const done = inject(PendingTasks).add();
			let destroyed = false;
			let finished = false;
			let stopWait: (() => void) | undefined;
			const finish = () => {
				stopWait?.();
				stopWait = undefined;
				if (!finished) {
					finished = true;
					done();
				}
			};
			inject(DestroyRef).onDestroy(() => {
				destroyed = true;
				finish();
			});
			// oxlint-disable-next-line promise/prefer-await-to-then -- Settles the task; `ready` never rejects.
			void deferred.ready.then((runtime) => {
				if (destroyed) {
					return;
				}
				const initialSnap = runtime?.kernel.getSnapshot();
				if (
					!runtime ||
					!initialSnap ||
					untracked(this.#options).enabled === false ||
					!initialSnap.policyPending ||
					initialSnap.resolution.status === 'failed'
				) {
					finish();
					return;
				}
				const unsubSnapshot = runtime.kernel.subscribe((snap) => {
					if (!snap.policyPending || snap.resolution.status === 'failed') {
						finish();
					}
				});
				const unsubInitFailed = runtime.kernel.events.on(
					'init:failed',
					({ nextRetryMs }) => {
						if (nextRetryMs === null) {
							finish();
						}
					}
				);
				const unsubCommandError = runtime.kernel.events.on(
					'command:error',
					({ command }) => {
						if (command === 'init') {
							finish();
						}
					}
				);
				stopWait = () => {
					unsubSnapshot();
					unsubInitFailed();
					unsubCommandError();
				};
			});
		}
		return deferred;
	}

	/**
	 * Server only: awaits `provideInthServer()`'s first-paint gate (if present),
	 * hydrates the server snapshot from it, and writes `BOOT_STATE_KEY` for the
	 * browser. Never starts the browser session runtime on the server.
	 */
	#prepareServerBoot(
		transferState: TransferState,
		options: InthResolvedOptions
	): void {
		const gate = inject(SERVER_STATE_GATE, { optional: true });
		const applyFirstPaint = async (fp: SessionFirstPaintBoot) => {
			this.#firstPaint.set(fp);
			const nextSnapshot = firstPaintToSnapshot(fp, {
				consentCategories: options.consentCategories,
				overrides: options.overrides,
			});
			this.#snapshot.set(nextSnapshot);
			const { planServerBoot } = await import('./deferred/plan-server-boot');
			transferState.set(
				BOOT_STATE_KEY,
				planServerBoot(fp, untracked(this.#options))
			);
		};
		const immediate = transferState.get(SERVER_STATE_KEY, null);
		if (immediate) {
			void inject(PendingTasks).run(() => applyFirstPaint(immediate));
			return;
		}
		if (!gate) {
			return;
		}
		void inject(PendingTasks).run(async () => {
			await gate.ready;
			const resolved = transferState.get(SERVER_STATE_KEY, null);
			if (resolved) {
				await applyFirstPaint(resolved);
			}
		});
	}

	#follow(kernel: ConsentKernel): void {
		this.#unsubscribeKernel();
		this.#unsubscribeOptOutConfirmation();
		this.#kernel.set(kernel);
		const syncConfirmation = () => {
			this.#optOutConfirmationOpen.set(isOptOutConfirmationOpen(kernel));
			this.#hasStandaloneOptOutConfirmation.set(
				hasOptOutConfirmationHost(kernel)
			);
		};
		syncConfirmation();
		this.#unsubscribeOptOutConfirmation = subscribeOptOutConfirmation(
			kernel,
			syncConfirmation
		);
		const emit = (snapshot: ConsentSnapshot) => {
			// On server before the engine runs, keep a first-paint snapshot set by `#prepareServerBoot`.
			const fp = untracked(this.#firstPaint);
			if (
				!this.#browser &&
				fp &&
				!snapshot.policy &&
				snapshot.externalPermissions === undefined
			) {
				return;
			}
			this.#snapshot.set(snapshot);
			for (const listener of [...this.#consentListeners]) {
				listener(snapshot.effectivePermissions as ConsentState);
			}
		};
		emit(kernel.getSnapshot());
		this.#unsubscribeKernel = kernel.subscribe(emit);
	}

	#createDraftState(): ConsentDraftState {
		const values = computed<Partial<ConsentState>>(() => {
			const effective = this.effectivePermissions();
			return { ...effective, ...this.#stagedValues() };
		});
		const vendors = this.#stagedVendors.asReadonly();
		const isStale = computed(() => {
			const staged = this.#stagedPolicyHash();
			const current = this.policy()?.hash ?? null;
			return staged !== null && current !== null && staged !== current;
		});
		const notePolicy = () => {
			if (untracked(this.#stagedPolicyHash) === null) {
				this.#stagedPolicyHash.set(untracked(this.policy)?.hash ?? null);
			}
		};
		return {
			isStale,
			reset: () => {
				this.#stagedValues.set({});
				this.#stagedVendors.set({});
				this.#stagedPolicyHash.set(null);
			},
			save: async () => {
				if (untracked(isStale)) {
					throw new Error(
						'The policy changed. Review your preferences before saving.'
					);
				}
				const stagedCats = untracked(this.#stagedValues);
				const stagedVends = untracked(this.#stagedVendors);
				const payload: Record<string, unknown> = { ...stagedCats };
				if (Object.keys(stagedVends).length > 0) {
					payload.vendors = { ...stagedVends };
				}
				const result = await untracked(this.#kernel).commands.save(
					payload as Parameters<ConsentKernel['commands']['save']>[0]
				);
				if (!result.ok) {
					throw new Error('Unable to save preferences.');
				}
				this.#stagedValues.set({});
				this.#stagedVendors.set({});
				this.#stagedPolicyHash.set(null);
			},
			set: (name, value) => {
				notePolicy();
				this.#stagedValues.update((current) => ({ ...current, [name]: value }));
			},
			setVendor: (vendorId, granted) => {
				notePolicy();
				this.#stagedVendors.update((current) => ({
					...current,
					[vendorId]: granted,
				}));
			},
			values,
			vendors,
		};
	}

	readonly #iabStoreRevision = signal(0);
	#unsubscribeIabStore: (() => void) | null = null;
	#followIabStore(handle: IABHandle | null): void {
		this.#unsubscribeIabStore?.();
		this.#unsubscribeIabStore =
			handle?.subscribe?.(() => {
				this.#iabStoreRevision.update((v) => v + 1);
			}) ?? null;
		this.#iabStoreRevision.update((v) => v + 1);
	}

	#projectIAB(): AngularIABState | null {
		this.#iabStoreRevision();
		this.#snapshot();
		const iab = this.#iabHandle()?.getState?.() ?? null;
		if (!iab) {
			return null;
		}
		const tab = this.#iabTab;
		return {
			...iab,
			...iabSurfaceActions(this.#iabHandle()),
			config: { cmpId: iab.cmpId, enabled: iab.enabled },
			isLoadingGVL: iab.enabled && !iab.gvl,
			nonIABVendors: iab.customVendors,
			preferenceCenterTab: tab() ?? 'purposes',
			setPreferenceCenterTab: (next) => tab.set(next),
		};
	}
}
