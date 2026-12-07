/**
 * Kernel verbs that only core's own modules call: the runtime, persistence
 * and the records clear. They exist on every kernel `createConsentKernel()`
 * returns but are not part of {@link ConsentKernel}, the public interface.
 *
 * Callers cast with a type-only import, so a module loaded on demand gains
 * no import edge.
 *
 * @internal
 */
import type { UserConsent } from '@inth/sdk-schema/types';

import type {
	ConsentKernel,
	HydrationRecords,
	HydrationResult,
	InitResponse,
	KernelEvent,
	KernelUser,
} from '../consent-kernel.model';
import type { OptOutReceiptData } from '../libs/opt-out-state.model';
import type {
	AccountConsentLayer,
	AccountLayerSource,
	BrowserConsentRecords,
} from './account-layer';

/**
 * Kernel verbs shared by both the policies session kernel and the legacy
 * kernel: session access, revocation notifications, one-time legacy hydration,
 * identity clearing, save replay, and internal event emission.
 *
 * @internal
 */
export interface SharedInternalKernel extends ConsentKernel {
	/**
	 * The contract-2 consent session, or `null` before `init()` creates it.
	 * Absent on contract-1 kernels.
	 */
	getSession?: () => unknown;
	/**
	 * Subscribe to visitor acts that close an open gate on a contract-2
	 * session, fired once the refusal is queued and stored. Receives the
	 * in-flight flush promise when a send was started, else `null`.
	 */
	onSessionRevocation?: (
		listener: (flushing: Promise<void> | null) => void
	) => () => void;
	/**
	 * Apply validated stored records without creating a choice.
	 */
	hydrate: (records: HydrationRecords) => HydrationResult;
	/**
	 * Sign the identified account out: `snapshot.user` becomes `null`.
	 */
	clearIdentity: () => void;
	/**
	 * Send queued saves now. Does nothing once disposed.
	 */
	replaySaves: () => void;
	readonly events: ConsentKernel['events'] & {
		/** Announce an event the kernel did not produce itself. */
		emit: (event: KernelEvent) => void;
	};
}

/**
 * Legacy kernel verbs called by contract-1 persistence, account-layer sync,
 * and `assembleConsentRuntime`.
 *
 * @internal
 */
export interface InternalKernel extends SharedInternalKernel {
	/**
	 * Apply an init response synchronously, in place of the attempt that
	 * would have fetched it; an attempt in flight then applies nothing.
	 */
	adoptInit: (response: InitResponse, afterStart: boolean) => void;
	/**
	 * Mark the kernel live in a visitor's browser.
	 *
	 * @param at - Impression time for a surface already visible. Defaults to now.
	 */
	markLive: (at?: number) => void;
	/**
	 * Mark `id` as an ID Inth generated that no record carries, or clear the
	 * mark with `null`.
	 */
	markProvisionalSubject: (id: string | null) => void;
	/** The ID {@link markProvisionalSubject} marked, `null` for none. */
	getProvisionalSubject: () => string | null;
	/**
	 * Keep save requests from leaving until `until` settles, whether it
	 * resolves or rejects.
	 */
	holdSaves: (until: Promise<unknown>) => void;
	/**
	 * The pending promise passed to {@link holdSaves}, or `undefined` once
	 * every local write hold has settled.
	 */
	getSavesHold: () => Promise<unknown> | undefined;
	/**
	 * Whether this browser has already handed a GPC opt-out request to the save
	 * outbox for the currently held opt-out record.
	 */
	isOptOutGpcReported: () => boolean;
	/**
	 * Subscribe to live changes to the local GPC report mark so persistence
	 * stores it beside the opt-out record without emitting `opt-out:recorded`.
	 */
	onOptOutGpcReportedChange: (
		listener: (reported: boolean) => void
	) => () => void;
	/**
	 * Local-only receipt data kept beside the held opt-out record.
	 */
	getOptOutReceiptData: () => Readonly<OptOutReceiptData>;
	/**
	 * Immutable revision-0 local receipt data, matching `getServerSnapshot()`.
	 */
	getServerOptOutReceiptData: () => Readonly<OptOutReceiptData>;
	/**
	 * Subscribe to changes in local opt-out receipt data.
	 */
	onOptOutReceiptDataChange: (
		listener: (
			data: Readonly<OptOutReceiptData>,
			fromHydration?: boolean
		) => void
	) => () => void;
	/**
	 * Number of direct opt-out and lift requests currently in flight.
	 */
	getOptOutRequestsInFlight: () => number;
	/**
	 * Subscribe to changes in the in-flight opt-out and lift request count.
	 */
	onOptOutRequestsChange: (listener: (inFlight: number) => void) => () => void;
	/** Browser-made consent records kept apart from the account consent layer. */
	getBrowserRecords: () => BrowserConsentRecords;
	/** Current account consent layer, or `null` when none is held. */
	getAccountLayer: () => AccountConsentLayer | null;
	/** Provenance (`'incoming' | 'stored'`) of the current account consent layer. */
	getAccountLayerSource: () => AccountLayerSource;
	/**
	 * Atomically update the current user (dropping any mismatched account layer)
	 * and optionally set `userConsentPending` or apply a resolved `userConsent`
	 * (`UserConsent | null`) in one single kernel commit.
	 */
	setUserWithPending: (
		user: KernelUser | null,
		options?:
			| boolean
			| {
					readonly pending?: boolean;
					readonly userConsent?: UserConsent | null;
			  }
	) => void;
	/**
	 * Monotonic generation bumped on user change, logout, clear, dispose, and
	 * successful account opt-out lift. Async `userConsent` Promises capture it
	 * before awaiting and drop results if it moved.
	 */
	getAccountSyncGeneration: () => number;
	/** Bump the account sync generation and return the new value. */
	bumpAccountSyncGeneration: () => number;
	/** Arm or release the `userConsentPending` hold on the kernel snapshot. */
	setUserConsentPending: (pending: boolean) => void;
	/**
	 * Sync a `UserConsent` document and optionally release `userConsentPending`
	 * in one atomic commit so no intermediate snapshot runs with `pending: false`
	 * before the resolved document applies.
	 */
	settleUserConsent: (
		value: UserConsent | null | undefined,
		options?: { clearPending?: boolean; forceClientSync?: boolean }
	) => boolean;
	/**
	 * Subscribe to changes to the account consent layer so persistence can
	 * schedule writes or synchronously delete account storage on drop.
	 */
	onAccountLayerChange: (
		listener: (
			layer: AccountConsentLayer | null,
			fromHydration: boolean
		) => void
	) => () => void;
}
