/**
 * The page-level consent client's public shape, shared by the first-load
 * shell (`./browser/start-deferred-client`) and the engine
 * (`./boot-client-engine`). Types only.
 */

import type {
	ConsentSnapshot,
	ConsentState,
	HasTarget,
	KernelUser,
	LegacyCondition,
	ResolvedVendor,
	Unsubscribe,
	VendorChoice,
} from '@inth/sdk/engine';
import type { ConsentRuntime } from '@inth/sdk/runtime';

import type {
	AstroConsentSession,
	InthResolvedOptions,
} from './inth-options.model';

/** Which preference surface a caller asked to open. */
export type ConsentDialogKind = 'preferences' | 'iab';

/** Actions the banner can trigger. */
export type ConsentAction =
	| 'accept'
	| 'reject'
	| 'customize'
	| 'save'
	| 'opt-out'
	| 'dismiss'
	| 'close';

/**
 * What {@link AstroConsentClient.save} records: categories to grant or
 * deny, and optionally per-vendor grants keyed by vendor id.
 */
export type AstroConsentSaveInput = Partial<ConsentState> & {
	/**
	 * Per-vendor grants keyed by the ids declared in `vendors`. `false` turns
	 * a vendor off inside a granted category. Vendors left out keep their
	 * recorded state. Ignored under an IAB policy.
	 */
	vendors?: Record<string, boolean>;
};

/** The page-level consent client. */
export interface AstroConsentClient {
	/**
	 * The runtime that owns this page's kernel.
	 *
	 * The consent engine loads after the page for a visitor the banner asks
	 * to choose, so this is `undefined` until {@link AstroConsentClient.ready}
	 * resolves. Every other member works before then.
	 */
	readonly runtime: ConsentRuntime | undefined;
	readonly options: InthResolvedOptions;
	/**
	 * Contract 2: the page's consent session, the one `clientEntrypoint`
	 * passed as `session`, or `null` on contract 1. Read its envelope, text
	 * and gates, and press its controls, for a headless UI (impl/sdk.md §4.4).
	 */
	readonly session: AstroConsentSession | null;
	/**
	 * Resolves once the consent engine has loaded and `runtime` is set.
	 * Reading it does not load the engine.
	 */
	readonly ready: Promise<void>;
	/** The current consent snapshot. */
	getConsent: () => ConsentSnapshot;
	/**
	 * Observe consent changes.
	 *
	 * @param listener - Called with every new snapshot.
	 */
	subscribe: (listener: (snapshot: ConsentSnapshot) => void) => Unsubscribe;
	/**
	 * Open a dialog, mounting its island on first use.
	 *
	 * @param kind - `'preferences'` (default) or `'iab'`.
	 * @param tab - Which IAB preference-centre tab to land on. Ignored by
	 * the preferences dialog, which has no tabs.
	 */
	openDialog: (
		kind?: ConsentDialogKind,
		tab?: 'purposes' | 'vendors'
	) => Promise<void>;
	/** Close the open dialog or opt-out confirmation view. */
	closeDialog: () => void;
	/**
	 * Record an opt-out in one click and open the confirmation view under an
	 * opt-out rule, or open the preference dialog under other models. On
	 * contract 2, presses the envelope's unused right links.
	 */
	optOut: (opener?: HTMLElement | null) => Promise<void>;
	/**
	 * Without IAB, accept every category in scope.
	 * On contract 2, presses the envelope's `accept-all`. Under an IAB policy, the CMP
	 * grants only the vendors' declared processing after publisher restrictions
	 * apply, including custom vendors. Optional categories without declared
	 * consent purposes remain denied. The TC string records the IAB signals.
	 * The open banner or dialog closes once the choice is recorded locally,
	 * before the backend answers.
	 */
	acceptAll: () => Promise<void>;
	/**
	 * Reject everything but strictly necessary, through the CMP under an IAB
	 * policy. On contract 2, presses the envelope's `reject-all`. Closes the open surface like {@link AstroConsentClient.acceptAll}.
	 */
	rejectAll: () => Promise<void>;
	/**
	 * Save a specific set of consents. The open banner or dialog closes once
	 * the choice is recorded locally. On contract 2, sets each purpose's and
	 * each vendor's switch in the envelope and saves them.
	 *
	 * @param consents - The categories to persist, and optionally per-vendor
	 * grants under `vendors`.
	 * @example
	 * ```ts
	 * await getConsentClient()?.save({
	 *   measurement: true,
	 *   vendors: { posthog: false },
	 * });
	 * ```
	 */
	save: (consents: AstroConsentSaveInput) => Promise<void>;
	/**
	 * Vendors declared for vendor-level consent: from the `vendors` option,
	 * the backend manifest, and the slugs on scripts and iframes. Empty under
	 * an IAB policy, where the TC string decides.
	 */
	getDeclaredVendors: () => readonly ResolvedVendor[];
	/**
	 * The visitor's recorded vendor decision: the ids they turned off.
	 *
	 * @returns The decision, whose `denied` list is empty after a bulk action
	 * lifted every denial, or `null` when no vendor decision was recorded.
	 */
	getVendorChoice: () => Readonly<VendorChoice> | null;
	/**
	 * Whether a purpose, a service or one of a service's operations may
	 * run: the one `has()` every framework shares.
	 *
	 * @param target - A purpose (`'measurement'`), `{ service }` or
	 * `{ service, operation }`. A category condition still works and is
	 * deprecated.
	 * @returns `true` while the target's gate is open; `false` until the
	 * consent engine has loaded.
	 * @example
	 * ```ts
	 * if (getConsentClient()?.has({ service: 'posthog' })) {
	 *   startAnalytics();
	 * }
	 * ```
	 */
	has: (target: HasTarget | LegacyCondition) => boolean;
	/**
	 * Whether a vendor may load: it is declared, its category condition
	 * passes, and outside an IAB policy the visitor has not turned it off.
	 * Under contract 2 the vendor id is a service id: `has({ service })`.
	 *
	 * @param vendorId - Vendor id as declared in `vendors`, on a script or by
	 * the backend.
	 * @returns `true` while the vendor may load. An id nothing declares, such
	 * as a typo, returns `false` and logs a development warning.
	 * @example
	 * ```ts
	 * const client = getConsentClient();
	 * client?.subscribe(() => {
	 *   if (client.isVendorAllowed('youtube')) {
	 *     mountVideo();
	 *   }
	 * });
	 * ```
	 */
	isVendorAllowed: (vendorId: string) => boolean;
	/**
	 * Associate this consent record with an external identity, or sign out by
	 * passing `null` or `undefined`.
	 */
	identify: (user?: KernelUser | null) => Promise<void>;
	/** Tear the runtime down. Mainly for tests. */
	dispose: () => void;
}

/**
 * The client the engine builds, whose `runtime` is set from the start: what
 * the first-load shell attaches once its engine has loaded.
 *
 * @internal
 */
export type AstroEngineClient = AstroConsentClient & {
	readonly runtime: ConsentRuntime;
};
