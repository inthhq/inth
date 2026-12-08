/**
 * The hooks `@inth/solid` exports. A hook that reads state returns an
 * accessor, so the caller updates only where it calls it. A hook that acts
 * returns a plain function.
 *
 * A hook argument that can change takes a value or an accessor:
 * `useConsent(() => props.category)`.
 */

import {
	applyExperimentAssignment,
	applyExperimentTheme,
	hasIn,
} from '@inth/sdk/engine';
import type {
	AllConsentNames,
	ConsentKernel,
	ConsentPresentation,
	ConsentSnapshot,
	ConsentState,
	ExperimentAssignment,
	HasTarget,
	KernelActiveUI,
	KernelBranding,
	KernelIABState,
	KernelModel,
	KernelOverrides,
	KernelUser,
	LegacyCondition,
	LocationResponse,
	OptOutResult,
	PreferencesPresentation,
	PromptPresentation,
	SaveUISource,
} from '@inth/sdk/engine';
import {
	EMPTY_OPT_OUT_STATE,
	getKernelSession,
	isSessionIABPolicy,
	onKernelSession,
	resolveSessionLocation,
	resolveSessionOptOut,
	sameOptOutState,
} from '@inth/sdk/session';
import type { ConsentSession } from '@inth/sdk/session';
import {
	closeOptOutConfirmation,
	isOptOutConfirmationOpen,
	openOptOutConfirmation,
	optOutConsentSurface,
	readFocusedElement,
	showConsentSurface,
} from '@inth/sdk/surface-actions';
import type { OptOutState } from '@inth/sdk/surface-state';
import type { Theme } from '@inth/sdk/ui/theme';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { isServer } from '@solidjs/web';
import { createMemo, onCleanup } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext, useKernel } from './context';
import type {
	SessionSource,
	SessionSurface,
	SolidConsentSession,
} from './runtime/session-surface';
import { fromStore, read } from './utils/accessors';
import type { MaybeAccessor } from './utils/accessors';

const EMPTY_CATEGORIES: readonly AllConsentNames[] = Object.freeze([]);
const ALL_PURPOSES = new Set<string>([
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
]);

/**
 * One slice of the kernel snapshot. Its readers update only when the
 * selected value changes, so a selector returns a primitive or a reference
 * the snapshot already holds.
 */
const useKernelSelector = function useKernelSelector<Slice>(
	selector: (snapshot: ConsentSnapshot) => Slice
): Accessor<Slice> {
	const context = useConsentContext();
	return createMemo(() => selector(context.snapshot()));
};

/**
 * Like {@link useKernelSelector}, for selectors that evaluate a gate at a
 * point in time. A server render evaluates at the snapshot's own
 * `evaluatedAt`, so it never reads the clock. In the browser the gate is
 * evaluated at `Date.now()`, so an expiry the kernel's deadline timer has
 * not processed yet still denies.
 */
const useGateSelector = function useGateSelector<Slice>(
	selector: (snapshot: ConsentSnapshot, now: number) => Slice
): Accessor<Slice> {
	const context = useConsentContext();
	return createMemo(() => {
		const snapshot = context.snapshot();
		return selector(snapshot, isServer ? snapshot.evaluatedAt : Date.now());
	});
};

/** The session surface, or `null` before the policy arrives. */
export const useSessionSurface =
	function useSessionSurface(): Accessor<SessionSurface | null> {
		return useConsentContext().sessionSurface;
	};

/**
 * The full snapshot. For code that needs several slices; a narrow hook
 * updates less often.
 */
export const useSnapshot = function useSnapshot(): Accessor<ConsentSnapshot> {
	return useConsentContext().snapshot;
};

/**
 * Effective permission for one category or purpose from the session's
 * gates.
 */
export const useConsent = function useConsent(
	category: MaybeAccessor<AllConsentNames>
): Accessor<boolean> {
	return useKernelSelector(
		(snapshot) => snapshot.effectivePermissions[read(category)]
	);
};

/**
 * Effective permissions for all categories and purposes from the session's
 * gates. Use {@link useExplicitChoice} for recorded choices.
 */
export const useConsents = function useConsents(): Accessor<
	Readonly<ConsentState>
> {
	return useKernelSelector((snapshot) => snapshot.effectivePermissions);
};

/** Current overrides (country, region, language, GPC). */
export const useOverrides = function useOverrides(): Accessor<
	Readonly<KernelOverrides>
> {
	return useKernelSelector((snapshot) => snapshot.overrides);
};

/** Identified user or `null`. */
export const useUser =
	function useUser(): Accessor<Readonly<KernelUser> | null> {
		return useKernelSelector((snapshot) => snapshot.user);
	};

/** Geographic context resolved by the policies session, or `null` before init. */
export const useLocation =
	function useLocation(): Accessor<Readonly<LocationResponse> | null> {
		const surface = useSessionSurface();
		return createMemo(() => {
			const territory = (
				surface()?.session.view as
					| { resolution?: { place?: { territory?: string | null } } }
					| null
					| undefined
			)?.resolution?.place?.territory;
			return resolveSessionLocation(territory);
		});
	};

/** Active branding identifier. */
export const useBranding = function useBranding(): Accessor<KernelBranding> {
	return useKernelSelector((snapshot) => snapshot.branding);
};

/**
 * Whether the policies session holds a resolved policy (or server first
 * paint).
 */
export const useHasConsentPolicy =
	function useHasConsentPolicy(): Accessor<boolean> {
		return useKernelSelector((snapshot) => snapshot.policy !== null);
	};

/**
 * Whether any prebuilt consent surface has something to show: a policy is
 * resolved and either a first layer is owed or the envelope offers settings
 * or rights controls.
 */
export const useHasConsentUI = function useHasConsentUI(): Accessor<boolean> {
	const surface = useSessionSurface();
	const kernelHas = useKernelSelector(
		(snapshot) =>
			snapshot.externalPermissions === undefined &&
			snapshot.policy !== null &&
			snapshot.firstLayer !== 'none'
	);
	return createMemo(() => {
		const current = surface();
		if (current) {
			return (
				current.banner !== null ||
				current.settings !== null ||
				current.rightEntries.length > 0 ||
				current.rowViews.length > 0
			);
		}
		return kernelHas();
	});
};

/** Whether Inth or an external CMP offers a preferences control. */
export const useHasConsentPreferences =
	function useHasConsentPreferences(): Accessor<boolean> {
		const surface = useSessionSurface();
		const external = useKernelSelector(
			(snapshot) => snapshot.externalPermissions !== undefined
		);
		const hasUI = useHasConsentUI();
		return createMemo(() => {
			if (external()) {
				return true;
			}
			const current = surface();
			if (current) {
				return (
					current.settings !== null ||
					current.rightEntries.length > 0 ||
					current.rowViews.length > 0
				);
			}
			return hasUI();
		});
	};

/**
 * Active model: `'iab'` when the policy includes the `iab-tcf` adapter,
 * `'policies'` when a policy is resolved, or `null` before a policy
 * arrives.
 */
export const useModel = function useModel(): Accessor<KernelModel | null> {
	return useKernelSelector((snapshot) => {
		if (snapshot.policy === null) {
			return null;
		}
		return isSessionIABPolicy(snapshot) ? 'iab' : 'policies';
	});
};

/** Which UI surface to render (`'none'`, `'banner'` or `'dialog'`). */
export const useActiveUI = function useActiveUI(): Accessor<KernelActiveUI> {
	return useKernelSelector((snapshot) => snapshot.activeUI);
};

/** Distinct purposes declared by the resolved policy's operations. */
export const usePolicyCategories = function usePolicyCategories(): Accessor<
	readonly AllConsentNames[]
> {
	const policy = useKernelSelector((snapshot) => snapshot.policy);
	return createMemo(() => {
		const current = policy();
		if (!current) {
			return EMPTY_CATEGORIES;
		}
		const found = new Set<AllConsentNames>();
		for (const operation of current.operations) {
			for (const purpose of operation.purposes) {
				if (ALL_PURPOSES.has(purpose)) {
					found.add(purpose as AllConsentNames);
				}
			}
		}
		return found.size > 0 ? [...found] : EMPTY_CATEGORIES;
	});
};

/** Full IAB state (`null` when IAB is not mounted or active). */
export const useIABSnapshot =
	function useIABSnapshot(): Accessor<Readonly<KernelIABState> | null> {
		return useConsentContext().iabState;
	};

/** Is IAB active? */
export const useIABEnabled = function useIABEnabled(): Accessor<boolean> {
	const state = useIABSnapshot();
	return createMemo(() => state()?.enabled ?? false);
};

/** The preference centre's consent selection for one IAB vendor. */
export const useVendorConsent = function useVendorConsent(
	vendorId: MaybeAccessor<string | number>
): Accessor<boolean> {
	const state = useIABSnapshot();
	return createMemo(
		() => state()?.vendorConsents[String(read(vendorId))] ?? false
	);
};

/** The preference centre's consent selection for one IAB purpose (1-11). */
export const usePurposeConsent = function usePurposeConsent(
	purposeId: MaybeAccessor<number>
): Accessor<boolean> {
	const state = useIABSnapshot();
	return createMemo(() => state()?.purposeConsents[read(purposeId)] ?? false);
};

/** The preference centre's opt-in selection for one special feature (1 or 2). */
export const useSpecialFeatureOptIn = function useSpecialFeatureOptIn(
	featureId: MaybeAccessor<number>
): Accessor<boolean> {
	const state = useIABSnapshot();
	return createMemo(
		() => state()?.specialFeatureOptIns[read(featureId)] ?? false
	);
};

/** Latest TCF string. `null` until the IAB module encodes one. */
export const useTCString = function useTCString(): Accessor<string | null> {
	const state = useIABSnapshot();
	return createMemo(() => state()?.tcString ?? null);
};

/** Register categories used by scripts, frames, or other integrations. */
export const useRegisterConsentCategories =
	function useRegisterConsentCategories(): ConsentKernel['set']['registerConsentCategories'] {
		return useKernel().set.registerConsentCategories;
	};

// -- Action hooks -----------------------------------------------------------

/** Apply overrides (country, region, language, GPC). */
export const useSetOverrides = function useSetOverrides(): (
	input: KernelOverrides
) => void {
	return useKernel().set.overrides;
};

/**
 * Switch the consent language and load its wording from the policies
 * session.
 */
export const useSetLanguage = function useSetLanguage(): (
	code: string
) => void {
	const context = useConsentContext();
	return (code) => context.setLanguage(code);
};

/** Set the active UI surface (banner, dialog or none). */
export const useSetActiveUI = function useSetActiveUI(): (
	ui: KernelActiveUI
) => void {
	const kernel = useKernel();
	return (ui) => showConsentSurface(kernel, ui);
};

/** Persist current or given consents through the policies session. */
export const useSaveConsents =
	function useSaveConsents(): ConsentKernel['commands']['save'] {
		return useKernel().commands.save;
	};

/**
 * Subscribe to consent changes. The callback receives the effective
 * permissions whenever gates change.
 */
export const useSubscribeToConsentChanges =
	function useSubscribeToConsentChanges(): (
		listener: (state: ConsentState) => void
	) => () => void {
		const kernel = useKernel();
		return (listener) =>
			kernel.events.on('permissions:changed', ({ snapshot }) =>
				listener(snapshot.effectivePermissions)
			);
	};

/** Identify a user (`{ externalId, identityToken }`). */
export const useIdentify =
	function useIdentify(): ConsentKernel['commands']['identify'] {
		return useKernel().commands.identify;
	};

/** Run the kernel's `init()` through the policies session. */
export const useInit = function useInit(): ConsentKernel['commands']['init'] {
	return useKernel().commands.init;
};

/**
 * The visitor's recorded choice, or `null` until the visitor acts. Defaults
 * and browser signals such as Global Privacy Control leave this `null`.
 */
export const useExplicitChoice = function useExplicitChoice(): Accessor<
	ConsentSnapshot['explicitChoice']
> {
	return useKernelSelector((snapshot) => snapshot.explicitChoice);
};

/** `effectivePermissions` from the session kernel. */
export const useEffectivePermissions =
	function useEffectivePermissions(): Accessor<
		ConsentSnapshot['effectivePermissions']
	> {
		return useKernelSelector((snapshot) => snapshot.effectivePermissions);
	};

/** `promptRequirement` from the session kernel (derived from `firstLayer`). */
export const usePromptRequirement = function usePromptRequirement(): Accessor<
	ConsentSnapshot['promptRequirement']
> {
	return useKernelSelector((snapshot) => snapshot.promptRequirement);
};

/**
 * The stored record that the visitor dismissed a notice, or `null` until a
 * notice is dismissed.
 */
export const useNoticeDismissal = function useNoticeDismissal(): Accessor<
	ConsentSnapshot['noticeDismissal']
> {
	return useKernelSelector((snapshot) => snapshot.noticeDismissal);
};

/** `privacySignals` from the session kernel. */
export const usePrivacySignals = function usePrivacySignals(): Accessor<
	ConsentSnapshot['privacySignals']
> {
	return useKernelSelector((snapshot) => snapshot.privacySignals);
};

/** `restrictions` from the session kernel (derived from session gates). */
export const useRestrictions = function useRestrictions(): Accessor<
	ConsentSnapshot['restrictions']
> {
	return useKernelSelector((snapshot) => snapshot.restrictions);
};

/** Dismiss the current notice without recording a category choice. */
export const useDismissNotice =
	function useDismissNotice(): ConsentKernel['commands']['dismissNotice'] {
		return useKernel().commands.dismissNotice;
	};

/** The presentation experiment arm this visitor runs, or `null` when none. */
export const useExperiment =
	function useExperiment(): Accessor<Readonly<ExperimentAssignment> | null> {
		return useKernelSelector((snapshot) => snapshot.experiment);
	};

// -- Gates ------------------------------------------------------------------

/**
 * Whether a purpose, a service or one of a service's operations may run:
 * the one `has()` every framework shares.
 *
 * @param target - A purpose (`'analytics'`), `{ service }` or
 * `{ service, operation }`. A category condition still works and is
 * deprecated.
 *
 * @example
 * ```tsx
 * const analytics = useHas({ service: 'posthog' });
 * ```
 */
export const useHas = function useHas(
	target: MaybeAccessor<HasTarget | LegacyCondition>
): Accessor<boolean> {
	return useGateSelector((snapshot, now) =>
		hasIn(snapshot, typeof target === 'function' ? target() : target, now)
	);
};

/**
 * Whether one vendor may load: `useHas({ service: vendorId })`. An id
 * nothing declares returns `false` and logs a development warning.
 */
export const useVendorAllowed = function useVendorAllowed(
	vendorId: MaybeAccessor<string>
): Accessor<boolean> {
	return useHas(() => ({ service: read(vendorId) }));
};

// -- Presentation -----------------------------------------------------------

/**
 * The host presentation with the assigned experiment arm merged over it:
 * `options.presentation` itself while no arm is assigned.
 */
export const useResolvedPresentation =
	function useResolvedPresentation(): Accessor<
		ConsentPresentation | undefined
	> {
		const context = useConsentContext();
		const assignment = useExperiment();
		return createMemo(() =>
			applyExperimentAssignment(
				context.config().presentation,
				context.experimentDefinition,
				assignment()
			)
		);
	};

/**
 * The host theme with the assigned experiment arm's `theme` merged over
 * it: `options.theme` itself while no arm is assigned or the arm has no
 * theme.
 */
export const useResolvedTheme = function useResolvedTheme(): Accessor<
	Theme | undefined
> {
	const context = useConsentContext();
	const assignment = useExperiment();
	return createMemo(() =>
		applyExperimentTheme(
			context.config().theme,
			context.experimentDefinition,
			assignment()
		)
	);
};

const EMPTY_PROMPT: PromptPresentation = {};
const EMPTY_PREFERENCES: PreferencesPresentation = {};

/** Host first-layer presentation, with the experiment arm applied. */
export const usePromptPresentation =
	function usePromptPresentation(): Accessor<PromptPresentation> {
		const presentation = useResolvedPresentation();
		return createMemo(() => presentation()?.prompt ?? EMPTY_PROMPT);
	};

/** Host persistent preferences presentation, with the experiment arm applied. */
export const usePreferencesPresentation =
	function usePreferencesPresentation(): Accessor<PreferencesPresentation> {
		const presentation = useResolvedPresentation();
		return createMemo(() => presentation()?.preferences ?? EMPTY_PREFERENCES);
	};

// -- Opt-out ----------------------------------------------------------------

/**
 * Trigger an opt-out in one step and open the confirmation view under an
 * opt-out policy. Under any other policy model, open the preference dialog.
 *
 * @returns A function that records the opt-out locally without waiting on
 * the network and resolves with the kernel's {@link OptOutResult}.
 */
export const useOptOut = function useOptOut(): (context?: {
	uiSource?: SaveUISource;
}) => Promise<OptOutResult> {
	const kernel = useKernel();
	return async (context) => {
		const before = kernel.getSnapshot();
		if (before.contract !== 2) {
			return optOutConsentSurface(kernel, context);
		}
		const opener = readFocusedElement();
		if (before.externalPermissions !== undefined) {
			showConsentSurface(kernel, 'dialog');
			return { ok: false, reason: 'not-available' };
		}
		const session = getKernelSession(kernel) as ConsentSession | null;
		const beforeState = resolveSessionOptOut(session, before);
		const result = await kernel.commands.optOut({
			uiSource: context?.uiSource ?? before.activeUI,
		});
		if (
			(session !== null && !beforeState.available) ||
			(!result.ok && result.reason === 'not-available')
		) {
			closeOptOutConfirmation(kernel);
			showConsentSurface(kernel, 'dialog');
			return result;
		}
		if (before.activeUI === 'dialog') {
			showConsentSurface(kernel, 'none');
		}
		const afterState = resolveSessionOptOut(
			getKernelSession(kernel) as ConsentSession | null,
			kernel.getSnapshot()
		);
		if (afterState.honored && !isOptOutConfirmationOpen(kernel)) {
			openOptOutConfirmation(kernel, opener);
		}
		return result;
	};
};

/**
 * The opt-out display state and receipt, from the policies session's policy
 * rights, exercised restrictions, signals and local log. The same object is
 * returned while nothing in it changes.
 */
export const useOptOutState = function useOptOutState(): Accessor<OptOutState> {
	const kernel = useKernel();
	if (isServer) {
		return () => EMPTY_OPT_OUT_STATE;
	}
	return fromStore(
		(listener) => {
			let unsubscribeSession: (() => void) | undefined;
			const attachSession = () => {
				unsubscribeSession?.();
				const session = getKernelSession(kernel) as ConsentSession | null;
				unsubscribeSession = session?.subscribe(listener);
			};
			attachSession();
			const unsubscribeBridge = onKernelSession(kernel, () => {
				attachSession();
				listener();
			});
			const unsubscribeKernel = kernel.subscribe(listener);
			return () => {
				unsubscribeSession?.();
				unsubscribeBridge();
				unsubscribeKernel();
			};
		},
		() =>
			resolveSessionOptOut(
				getKernelSession(kernel) as ConsentSession | null,
				kernel.getSnapshot()
			),
		sameOptOutState
	);
};

// -- Session ----------------------------------------------------------------

/** The live policies session, or `null` before it starts. */
export const useConsentSession =
	function useConsentSession(): Accessor<SolidConsentSession | null> {
		const surface = useSessionSurface();
		return createMemo(() => surface()?.session ?? null);
	};

/** The current consent view, or `null` before the policy arrives. */
export const useConsentView =
	function useConsentView(): Accessor<SurfaceEnvelope | null> {
		const surface = useSessionSurface();
		return createMemo(() => surface()?.envelope ?? null);
	};

/** @deprecated Use {@link useConsentView}. */
export const useEnvelope = useConsentView;

/** `none`, `notice` or `choice`; `none` outside a session. */
export const usePromptKind = function usePromptKind(): Accessor<
	SurfaceEnvelope['firstLayer']
> {
	const surface = useSessionSurface();
	return createMemo(() => surface()?.envelope?.firstLayer ?? 'none');
};

/** @deprecated Use {@link usePromptKind}. */
export const useFirstLayer = usePromptKind;

/** A wording slot, formatted, or `null`. */
export const useText = function useText(
	slot: MaybeAccessor<string>
): Accessor<SurfaceLabel | null> {
	const surface = useSessionSurface();
	return createMemo(() => surface()?.text.slot(read(slot)) ?? null);
};

/** One envelope control with its text and the actions a custom part needs. */
export interface SessionControl {
	readonly control: SurfaceControl;
	/** The pack's text; `null` for a locked control the pack sent none for. */
	readonly label: SurfaceLabel | null;
	/** For a switch: on, counting an edit staged in settings. */
	readonly checked: boolean | undefined;
	/**
	 * Presses the control with the view this value was read from. A settings
	 * switch stages in the stock draft that Save commits; objection and step
	 * switches, links and buttons act at once.
	 */
	readonly press: (options?: {
		value?: boolean;
		source?: SessionSource;
	}) => void;
	/** A `ref` that binds the element for the render check. */
	readonly ref: (element: Element) => void;
}

const DRAFT_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

interface RowLike {
	id: string;
	checked: boolean;
	children: readonly unknown[];
}

const findRow = function findRow(
	rows: readonly RowLike[],
	id: string
): boolean | undefined {
	for (const row of rows) {
		if (row.id === id) {
			return row.checked;
		}
		const nested = findRow(row.children as readonly RowLike[], id);
		if (nested !== undefined) {
			return nested;
		}
	}
	return undefined;
};

/**
 * One envelope control by id, with view-bound actions on the same draft the
 * stock settings use, or `undefined` when the envelope does not offer it.
 */
export const useControl = function useControl(
	id: MaybeAccessor<string>
): Accessor<SessionControl | undefined> {
	const surface = useSessionSurface();
	// A `ref` callback has no owner, so the hook holds the binding and
	// releases it when the element changes or the caller is disposed.
	let release: (() => void) | undefined;
	onCleanup(() => release?.());
	return createMemo(() => {
		const current = surface();
		const controlId = read(id);
		const control = current?.envelope?.controls.find(
			(candidate) => candidate.id === controlId
		);
		if (!(current && control)) {
			return undefined;
		}
		const checked =
			control.value === undefined
				? undefined
				: (findRow(current.rowViews, controlId) ?? control.value === true);
		return {
			checked,
			control,
			label: current.text.labelOf(control),
			press(options = {}) {
				// The banner's set while the banner shows this control, else settings'.
				const bound =
					control.layer === 'first' && current.banner
						? current.banner.actions
						: current.actions;
				const actions = bound.as(options.source ?? 'custom-ui');
				if (control.value !== undefined) {
					const value = options.value ?? !checked;
					if (DRAFT_KINDS.has(control.kind)) {
						actions.toggle(controlId, value);
					} else {
						void actions.press(controlId, { value });
					}
				} else if (control.kind === 'right-link') {
					actions.pressRight(controlId, current.host);
				} else if (control.kind === 'close') {
					actions.close();
				} else if (control.kind === 'acknowledge') {
					actions.act('dismiss', current.host);
				} else if (control.kind === 'settings-link') {
					current.openSettings();
				} else {
					void actions.press(controlId);
				}
			},
			ref(element) {
				release?.();
				release = current.controller.bind(controlId, element);
			},
		};
	});
};
