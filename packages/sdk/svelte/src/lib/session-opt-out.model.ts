/**
 * Derives `OptOutState` and initial first-paint translations from a policies
 * session so `@inth/svelte` context getters answer from the active session
 * rather than contract-1 snapshot stubs.
 *
 * Mirrors `packages/sdk/browser/src/session-client-state.model.ts`.
 *
 * @internal
 */
import type {
	ConsentSnapshot,
	KernelTranslations,
	OptionalConsentCategory,
	OptOutLock,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutRight,
	OptOutState,
	OptOutVia,
	TranslationsResponse,
} from '@inth/sdk/engine';
import type { V3InitOutput } from '@inth/sdk/schema/v3';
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

const readSlot = (slots: unknown, key: string): string | undefined => {
	if (Array.isArray(slots)) {
		for (const entry of slots) {
			if (
				Array.isArray(entry) &&
				entry[0] === key &&
				typeof entry[1] === 'string'
			) {
				return entry[1];
			}
		}
		return undefined;
	}
	if (typeof slots === 'object' && slots !== null) {
		const value = (slots as Readonly<Record<string, unknown>>)[key];
		if (typeof value === 'string') {
			return value;
		}
		if (
			typeof value === 'object' &&
			value !== null &&
			typeof (value as { text?: unknown }).text === 'string'
		) {
			return (value as { text: string }).text;
		}
	}
	return undefined;
};

/**
 * Projects first-paint `V3Wording` into {@link KernelTranslations} so
 * synchronous SSR / first render exposes first-paint copy under `state.copy`
 * before `start()` completes.
 */
export const firstPaintWordingTranslations =
	function firstPaintWordingTranslations(
		wording: V3InitOutput['wording'] | undefined
	): KernelTranslations | undefined {
		if (!wording) {
			return undefined;
		}
		const { slots } = wording;
		const out: Record<string, Record<string, unknown>> = {};
		const put = (section: string, field: string, value: string | undefined) => {
			if (value === undefined) {
				return;
			}
			out[section] ??= {};
			out[section][field] = value;
		};
		put('cookieBanner', 'title', readSlot(slots, 'firstLayer.title'));
		put('cookieBanner', 'description', readSlot(slots, 'firstLayer.body'));
		put('consentManagerDialog', 'title', readSlot(slots, 'dialog.title'));
		put('consentManagerDialog', 'description', readSlot(slots, 'dialog.intro'));
		put('common', 'acceptAll', readSlot(slots, 'control.accept-all'));
		put('common', 'rejectAll', readSlot(slots, 'control.reject-all'));
		put('common', 'customize', readSlot(slots, 'control.settings-link'));
		put('common', 'save', readSlot(slots, 'control.save'));
		put('common', 'close', readSlot(slots, 'control.close'));
		const necessaryTitle = readSlot(slots, 'necessary.title');
		const necessaryDesc = readSlot(slots, 'necessary.description');
		if (necessaryTitle !== undefined || necessaryDesc !== undefined) {
			const necessary: Record<string, string> = {};
			if (necessaryTitle !== undefined) {
				necessary.title = necessaryTitle;
			}
			if (necessaryDesc !== undefined) {
				necessary.description = necessaryDesc;
			}
			out.consentTypes = { necessary };
		}
		return {
			language: wording.language,
			translations: out as unknown as TranslationsResponse,
		};
	};
