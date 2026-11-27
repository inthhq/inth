/**
 * Derives `OptOutState` and resolved location from a policies session so Vue
 * composables answer from the active session rather than contract-1 snapshot
 * stubs.
 *
 * Mirrors `packages/sdk/browser/src/session-client-state.model.ts`.
 *
 * @internal
 */
import type {
	ConsentSnapshot,
	LocationResponse,
	OptionalConsentCategory,
	OptOutLock,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutRight,
	OptOutState,
	OptOutVia,
} from '@inth/sdk/engine';
import type { ConsentSession } from '@inth/sdk/session';

/** Minimum wait before asking a visitor who opted out to opt back in (366 days). */
const OPT_OUT_REPROMPT_WAIT_MS = 366 * 86_400_000;

/** Optional categories in canonical order. */
const OPTIONAL_CATEGORIES: readonly OptionalConsentCategory[] = [
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

/** Canonical opt-out rights order. */
const CANONICAL_OPT_OUT_RIGHTS: readonly OptOutRight[] = [
	'sale',
	'share',
	'targeted_ads',
];

const ACTIVITY_TO_OPT_OUT_RIGHT: Readonly<Record<string, OptOutRight>> = {
	sale: 'sale',
	share: 'share',
	'targeted-ads': 'targeted_ads',
};

const EMPTY_OPT_OUT_STATE: OptOutState = Object.freeze({
	at: null,
	available: false,
	categories: [],
	decidingCategory: null,
	honored: false,
	lock: null,
	optInPromptAllowedAt: null,
	optedOut: false,
	reference: null,
	rights: [],
	scope: null,
	source: null,
	via: null,
});

const parseInstantMs = (value: string | undefined): number | null => {
	if (!value) {
		return null;
	}
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Derive {@link OptOutState} from the policies session and current snapshot.
 */
// oxlint-disable-next-line complexity -- Maps policy rights, exercised restrictions, and GPC signals to OptOutState.
export const resolveSessionOptOut = function resolveSessionOptOut(
	session: ConsentSession | null,
	snapshot: ConsentSnapshot
): OptOutState {
	const policy = session?.policy;
	if (!session || !policy || snapshot.externalPermissions !== undefined) {
		return EMPTY_OPT_OUT_STATE;
	}
	const available = policy.rights.length > 0;
	const targetedPurposes = new Set<string>();
	for (const right of policy.rights) {
		for (const target of right.targets) {
			targetedPurposes.add(target.purpose);
		}
	}
	for (const constraint of policy.constraints) {
		if (constraint.requirement === 'opt-out') {
			targetedPurposes.add(constraint.purpose);
		}
	}
	// Decision order matches contract 1's `policyOptOutCategories` (`marketing` first).
	const categories = OPTIONAL_CATEGORIES.filter((category) =>
		targetedPurposes.has(category)
	).reverse();
	const decidingCategory = categories[0] ?? null;

	const activeRights = session.state.rights;
	const activeSignals = session.state.signals.filter(
		(signal) =>
			signal.liftedAt === undefined &&
			policy.signals.some(
				(binding) =>
					binding.activity === signal.activity && binding.right === signal.right
			)
	);
	const optedOut = activeRights.length > 0 || activeSignals.length > 0;
	if (!optedOut) {
		return {
			at: null,
			available,
			categories,
			decidingCategory,
			honored: false,
			lock: null,
			optInPromptAllowedAt: null,
			optedOut: false,
			reference: null,
			rights: [],
			scope: null,
			source: null,
			via: null,
		};
	}

	const gpcLive =
		snapshot.privacySignals.gpc.active && policy.signals.length > 0;
	const hasAccountScope =
		activeRights.some((entry) => entry.scope === 'known-person') ||
		activeSignals.some((entry) => entry.scope === 'known-person');

	let lock: OptOutLock | null = null;
	if (gpcLive) {
		lock = 'gpc-active';
	} else if (hasAccountScope) {
		lock = 'held-by-account';
	}

	const via: OptOutVia =
		activeSignals.length > 0 || lock === 'gpc-active' ? 'signal' : 'request';
	const scope: OptOutReceiptScope = hasAccountScope ? 'account' : 'browser';

	const localRequestIds = new Set(
		session.state.log
			.filter((entry) => entry.effective)
			.map((entry) => entry.requestId)
	);
	let source: OptOutReceiptSource;
	if (activeRights.length === 0 && activeSignals.length > 0) {
		source = 'gpc';
	} else if (
		activeRights.some(
			(entry) =>
				entry.scope === 'device' || localRequestIds.has(entry.requestId)
		)
	) {
		source = 'click';
	} else if (hasAccountScope) {
		source = 'account';
	} else {
		source = 'click';
	}

	let latestAt: number | null = null;
	let latestRef: string | null = null;
	let latestLocalAt: number | null = null;
	let latestLocalRef: string | null = null;
	const recordTime = (
		iso: string,
		requestId: string,
		isLocal: boolean
	): void => {
		const ms = parseInstantMs(iso);
		if (ms !== null && (latestAt === null || ms >= latestAt)) {
			latestAt = ms;
			latestRef = requestId || null;
		} else if (latestRef === null && requestId) {
			latestRef = requestId;
		}
		if (
			isLocal &&
			requestId &&
			(latestLocalRef === null ||
				(ms !== null && (latestLocalAt === null || ms >= latestLocalAt)))
		) {
			latestLocalAt = ms;
			latestLocalRef = requestId;
		}
	};
	for (const entry of activeRights) {
		recordTime(entry.at, entry.requestId, localRequestIds.has(entry.requestId));
	}
	for (const entry of activeSignals) {
		recordTime(
			entry.firstSeenAt,
			entry.requestId,
			localRequestIds.has(entry.requestId)
		);
	}

	const rightById = new Map(policy.rights.map((right) => [right.id, right]));
	const mappedRights = new Set<OptOutRight>();
	const addActivity = (activity: string): void => {
		const mapped = ACTIVITY_TO_OPT_OUT_RIGHT[activity];
		if (mapped) {
			mappedRights.add(mapped);
		}
	};
	for (const entry of activeRights) {
		const def = rightById.get(entry.right);
		for (const activity of def?.activities ?? []) {
			addActivity(activity);
		}
	}
	for (const entry of activeSignals) {
		addActivity(entry.activity);
		const def = rightById.get(entry.right);
		for (const activity of def?.activities ?? []) {
			addActivity(activity);
		}
	}
	const rights = CANONICAL_OPT_OUT_RIGHTS.filter((right) =>
		mappedRights.has(right)
	);

	return {
		at: latestAt,
		available,
		categories,
		decidingCategory,
		honored: true,
		lock,
		optInPromptAllowedAt:
			latestAt === null ? null : latestAt + OPT_OUT_REPROMPT_WAIT_MS,
		optedOut: true,
		reference: latestLocalRef ?? latestRef,
		rights,
		scope,
		source,
		via,
	};
};

const locationByTerritory = new Map<string, Readonly<LocationResponse>>();

/**
 * Derive a {@link LocationResponse} from the policies session's resolved
 * territory (`'US-CA'` → `{ countryCode: 'US', regionCode: 'CA' }`,
 * `'DE'` → `{ countryCode: 'DE', regionCode: null }`). Cached per territory
 * so `reuseDisplayData` keeps reference identity across unrelated updates.
 */
export const resolveSessionLocation = function resolveSessionLocation(
	territory: string | null | undefined,
	fallback: Readonly<LocationResponse> | null
): Readonly<LocationResponse> | null {
	if (territory && !territory.startsWith('*')) {
		let cached = locationByTerritory.get(territory);
		if (!cached) {
			const dash = territory.indexOf('-');
			cached =
				dash > 0
					? Object.freeze({
							countryCode: territory.slice(0, dash),
							regionCode: territory.slice(dash + 1),
						})
					: Object.freeze({
							countryCode: territory,
							regionCode: null,
						});
			locationByTerritory.set(territory, cached);
		}
		return cached;
	}
	return fallback;
};
