import {
	categoryDecision,
	isCategoryAllowed,
} from '../lib/consent-selectors.model';
import type { ConsentDecision } from '../lib/consent-selectors.model';
import { getConsentClient } from '../native/create-consent-client';
import type { ConsentClient } from '../native/create-consent-client';
import type { ConsentSnapshot } from '../protocol';
import { OPTIONAL_CONSENT_CATEGORIES } from '../protocol/consent-vocabulary.model';
import type {
	AllConsentNames,
	OptionalConsentCategory,
} from '../protocol/consent-vocabulary.model';
import { resolveGoogleAdsConsent } from './google-consent-mode.model';
import type { GoogleAdsConsent } from './google-consent-mode.model';

/** An app-owned connection between native consent and one vendor SDK. */
export interface ConsentIntegration {
	/** Resolves when initial vendor calls return. Void APIs may still run natively. */
	readonly ready: Promise<void>;
	/** Reapply current permission, for example after the vendor is reset.
	 * @returns Completion of the supplied calls, rejecting on reported failure.
	 */
	sync: () => Promise<void>;
	/** Stop observing consent and disable the covered collection. Idempotent.
	 * @returns Completion of the supplied disable, rejecting on reported failure.
	 */
	disconnect: () => Promise<void>;
}

/** Shared configuration for an app-lifetime analytics connection. */
export interface AnalyticsIntegrationOptions {
	/** Category governing analytics. Defaults to `analytics`. */
	readonly category?: OptionalConsentCategory;
	/** Receives initial and later vendor failures. Collection cannot be assumed off
	 * when a vendor's own disable operation fails.
	 */
	readonly onError: (error: unknown) => void | Promise<void>;
	/** Native consent client. Defaults to the client's shared app instance. */
	readonly client?: ConsentClient;
}

/**
 * Serialize async vendor calls for state derived from several categories.
 *
 * `categories`, the ones the vendor depends on, are registered with the client
 * first, so a category-only policy's choice controls offer them, as a loaded
 * script's category is on the web.
 *
 * `read` derives the vendor's state from category permission. It is called with
 * a reader that denies everything once the integration disconnects. `apply`
 * pushes the state to the vendor, re-reading through `current` between calls,
 * and returns the state it left the vendor in. A later snapshot that changes
 * the derived state queues another apply. `previous` is the state the last
 * apply left, or `undefined` on the first apply, after `sync()`, on
 * `disconnect()` and after a failure, so a vendor whose start call must run
 * once per grant can tell a new grant from an unrelated change.
 *
 * A withdrawal never waits in the queue. Every apply that has not settled is
 * tracked with each category granted in any publication it has seen, because
 * it reads `current()` before each enabling call and may have enabled any of
 * them. When one of those is withdrawn, or the integration disconnects, the
 * withdrawal applies at once, whichever apply is still waiting on a vendor
 * call. Later updates wait for the withdrawal and every apply it overtook, then
 * the queue reapplies current state, so a grant that settles late cannot leave
 * the vendor enabled and a regrant cannot finish before the withdrawal. `apply`
 * must read `current()` before each call that enables collection.
 */
/** Reader passed to {@link connectSnapshotState} so helpers can read decisions, opt-out and GPP state. */
export interface ConsentStateReader {
	readonly connected: boolean;
	readonly snapshot: ConsentSnapshot;
	readonly client: ConsentClient;
	readonly isAllowed: (category: AllConsentNames) => boolean;
	readonly decision: (category: AllConsentNames) => ConsentDecision;
	readonly recordGrant: (token: string) => void;
}

/**
 * Serialize async vendor calls for state derived from a consent snapshot.
 *
 * Generalized core behind {@link connectConsentState}, letting helpers read
 * three-state {@link ConsentDecision} values, opt-out state and GPP state while
 * keeping the same withdrawal-preemption guarantees.
 */
export const connectSnapshotState = <StateType>(
	options: Pick<AnalyticsIntegrationOptions, 'client' | 'onError'>,
	categories: readonly AllConsentNames[],
	read: (reader: ConsentStateReader) => StateType,
	apply: (
		current: () => StateType,
		previous: StateType | undefined
	) => Promise<StateType>
): ConsentIntegration => {
	const client = options.client ?? getConsentClient();
	// Declared before the first read, so a category-only policy offers them.
	client.registerConsentCategories(categories);
	let connected = true;
	let applied: string | undefined;
	let last: { readonly state: StateType } | undefined;
	let tail = Promise.resolve();
	// Every apply that has not settled, oldest first: the state it works toward and
	// each permission token granted in any publication it has seen.
	const unsettled = new Map<
		number,
		{ readonly state: StateType; readonly granted: Set<string> }
	>();
	// The permission tokens granted in the last publication seen.
	let lastGranted: ReadonlySet<string> = new Set();
	// Bumped by every apply; only the newest may record what it left the vendor in.
	let generation = 0;
	// Set by a withdrawal that ran beside the queue: the next apply must not skip.
	let reapply = false;
	let disconnected: Promise<void> | undefined;
	const readFromSnapshot = (
		snapshot: ConsentSnapshot,
		isConnected: boolean
	) => {
		const granted = new Set<string>();
		const reader: ConsentStateReader = {
			client,
			connected: isConnected,
			decision: (category) => {
				if (!isConnected) {
					return 'denied';
				}
				const value = categoryDecision(snapshot, category);
				if (value === 'granted') {
					granted.add(category);
				}
				return value;
			},
			isAllowed: (category) => {
				const allowed = isConnected && isCategoryAllowed(snapshot, category);
				if (allowed) {
					granted.add(category);
				}
				return allowed;
			},
			recordGrant: (token) => {
				if (isConnected) {
					granted.add(token);
				}
			},
			snapshot,
		};
		return { granted, state: read(reader) };
	};
	const readGranted = () => readFromSnapshot(client.getSnapshot(), connected);
	const current = () => readGranted().state;
	const reportFailure = async (update: Promise<void>): Promise<void> => {
		try {
			await update;
		} catch (error) {
			try {
				await options.onError(error);
			} catch (reporterError) {
				// oxlint-disable-next-line no-console -- A failed error reporter needs an independent visible fallback.
				console.error(
					'[Inth] Analytics integration error reporter failed.',
					reporterError
				);
			}
		}
	};
	const run = async (
		next: ReturnType<typeof readGranted>,
		previous: StateType | undefined
	): Promise<void> => {
		generation += 1;
		const mine = generation;
		unsettled.set(mine, { granted: new Set(next.granted), state: next.state });
		try {
			const state = await apply(current, previous);
			if (mine === generation) {
				applied = JSON.stringify(state);
				last = { state };
			}
		} finally {
			unsettled.delete(mine);
		}
	};
	const enqueue = (force = false): Promise<void> => {
		const reconcile = async () => {
			const next = readGranted();
			if (!force && !reapply && applied === JSON.stringify(next.state)) {
				return;
			}
			const previous = force || reapply ? undefined : last?.state;
			reapply = false;
			applied = undefined;
			last = undefined;
			await run(next, previous);
		};
		// A failed vendor call must not prevent a subsequent withdrawal or retry.
		// oxlint-disable-next-line promise/prefer-await-to-then -- Both outcomes must continue the same serialized queue.
		const update = tail.catch(() => undefined).then(reconcile);
		tail = update;
		void reportFailure(update);
		return update;
	};
	// Apply a withdrawal beside the queue when it takes back a permission an apply
	// that has not settled may have enabled. Disconnecting withdraws everything,
	// so it never waits behind an apply that has not settled.
	const preemptWithdrawal = (everything = false): Promise<void> | undefined => {
		const next = readGranted();
		const before = lastGranted;
		lastGranted = next.granted;
		let withdrawn = everything && unsettled.size > 0;
		let newest: StateType | undefined;
		for (const entry of unsettled.values()) {
			for (const token of entry.granted) {
				if (before.has(token) && !next.granted.has(token)) {
					withdrawn = true;
				}
			}
			// It may enable anything granted while it waits.
			for (const token of next.granted) {
				entry.granted.add(token);
			}
			newest = entry.state;
		}
		if (!withdrawn) {
			return;
		}
		reapply = true;
		const update = run(next, newest);
		void reportFailure(update);
		// Later updates wait for this withdrawal as well as the applies it overtook.
		const overtaken = tail;
		tail = (async () => {
			await Promise.allSettled([overtaken, update]);
		})();
		enqueue();
		return update;
	};
	const unsubscribe = client.subscribe(
		(snapshot) => JSON.stringify(readFromSnapshot(snapshot, true).state),
		() => {
			if (!preemptWithdrawal()) {
				enqueue();
			}
		}
	);
	lastGranted = readGranted().granted;
	const ready = enqueue();
	const disconnect = (): Promise<void> => {
		if (disconnected) {
			return disconnected;
		}
		connected = false;
		// The vendor may have reset its own opt-in since our last update.
		applied = undefined;
		last = undefined;
		unsubscribe();
		const update = preemptWithdrawal(true) ?? enqueue();
		disconnected = update;
		// oxlint-disable-next-line promise/prefer-await-to-then -- Preserve the caller's rejection while allowing a later teardown retry.
		update.catch(() => {
			disconnected = undefined;
		});
		return update;
	};
	return {
		disconnect,
		ready,
		sync: () => (connected ? enqueue(true) : disconnect()),
	};
};

export const connectConsentState = <StateType>(
	options: Pick<AnalyticsIntegrationOptions, 'client' | 'onError'>,
	categories: readonly AllConsentNames[],
	read: (isAllowed: (category: AllConsentNames) => boolean) => StateType,
	apply: (
		current: () => StateType,
		previous: StateType | undefined
	) => Promise<StateType>
): ConsentIntegration =>
	connectSnapshotState(
		options,
		categories,
		(reader) => read(reader.isAllowed),
		apply
	);

export const optionalCategory = (
	options: AnalyticsIntegrationOptions,
	fallback: OptionalConsentCategory
): OptionalConsentCategory => {
	const category = options.category ?? fallback;
	if (!OPTIONAL_CONSENT_CATEGORIES.includes(category)) {
		throw new TypeError('Analytics integrations require an optional category.');
	}
	return category;
};

/** Normalized mapping from vendor consent IDs to the optional Inth categories that grant each ID. */
export interface NormalizedCategoryMapping {
	readonly categories: readonly OptionalConsentCategory[];
	readonly requirements: readonly (readonly [
		string,
		readonly OptionalConsentCategory[],
	])[];
}

/** Validate and normalize an Inth-to-vendor category mapping. */
export const normalizeCategoryMapping = (
	mapping: Partial<Record<OptionalConsentCategory, readonly string[]>>
): NormalizedCategoryMapping => {
	const entries = Object.entries(mapping);
	if (entries.length === 0) {
		throw new TypeError(
			'Category mapping must contain at least one optional category.'
		);
	}
	const byId = new Map<string, OptionalConsentCategory[]>();
	const categorySet = new Set<OptionalConsentCategory>();
	for (const [rawCategory, rawIds] of entries) {
		if (
			!OPTIONAL_CONSENT_CATEGORIES.includes(
				rawCategory as OptionalConsentCategory
			)
		) {
			throw new TypeError(
				'Category mapping requires optional consent categories.'
			);
		}
		const category = rawCategory as OptionalConsentCategory;
		const ids = (rawIds ?? [])
			.map((id) => id.trim())
			.filter((id) => id.length > 0);
		if (ids.length === 0) {
			throw new TypeError(
				`Category ${category} must map to at least one non-blank ID.`
			);
		}
		categorySet.add(category);
		for (const id of ids) {
			const list = byId.get(id) ?? [];
			if (!list.includes(category)) {
				list.push(category);
			}
			byId.set(id, list);
		}
	}
	const categories = OPTIONAL_CONSENT_CATEGORIES.filter((category) =>
		categorySet.has(category)
	);
	const requirements = [...byId.keys()]
		.sort()
		.map((id) => [id, byId.get(id) ?? []] as const);
	return { categories, requirements };
};

/** Serialize async vendor calls and re-read native authority before each apply. */
export const connectConsentIntegration = (
	options: AnalyticsIntegrationOptions,
	apply: (isAllowed: () => boolean) => Promise<boolean>,
	fallback: OptionalConsentCategory = 'analytics'
): ConsentIntegration => {
	const category = optionalCategory(options, fallback);
	return connectConsentState(
		options,
		[category],
		(isAllowed) => isAllowed(category),
		apply
	);
};

/**
 * Make every call, in order, without waiting for one to settle before making the
 * next, then wait for all of them. Withdrawal paths use this so a call that
 * throws, rejects or never settles cannot stop a later call from turning
 * collection off.
 *
 * @param calls - Vendor calls that each restrict collection.
 * @returns Resolves when every call settled; rejects with the first failure.
 */
export const settleAll = async (
	calls: readonly (() => void | Promise<void>)[]
): Promise<void> => {
	const results = await Promise.allSettled(
		calls.map(async (call) => {
			await call();
		})
	);
	for (const result of results) {
		if (result.status === 'rejected') {
			throw result.reason;
		}
	}
};

/** Whether a vendor may run under its category, with the advertising types. */
export interface TrackingAndAds {
	readonly tracking: boolean;
	readonly ads: GoogleAdsConsent;
}

/**
 * Connect a vendor that runs under one category, defaulting to marketing, and
 * also takes the Consent Mode advertising types.
 */
export const connectTrackingAndAds = (
	options: AnalyticsIntegrationOptions,
	apply: (
		current: () => TrackingAndAds,
		previous: TrackingAndAds | undefined
	) => Promise<TrackingAndAds>
): ConsentIntegration => {
	const category = optionalCategory(options, 'marketing');
	return connectConsentState(
		options,
		[category, 'marketing'],
		(isAllowed) => ({
			ads: resolveGoogleAdsConsent(isAllowed),
			tracking: isAllowed(category),
		}),
		apply
	);
};
