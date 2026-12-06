/**
 * The opt-out under contract 2, as web's kernel runs it over the session:
 * `resolveSessionOptOut` (`@inth/sdk/session`) reads {@link OptOutState} off
 * the session, and `optOutAll` and `optInAll` (`session-kernel.ts`) exercise
 * and lift the rights the envelope's right links offer.
 *
 * It is restated here because the main entry may not import a web package
 * (see `dependency-boundary.test.ts`). Under contract 1 the native core
 * answers the same questions through the client.
 */

import type { SessionCommandSource } from '../protocol/commit-payload.model';
import type {
	ClientPolicyRight,
	EnvelopeControl,
	SessionScope,
} from '../protocol/consent-snapshot.model';
import type {
	OptionalConsentCategory,
	OptOutRecord,
	OptOutRight,
} from '../protocol/consent-vocabulary.model';
import type { SaveUISource } from '../protocol/native-events.model';
import { EMPTY_OPT_OUT_STATE } from '../protocol/opt-out.model';
import type {
	OptInResult,
	OptOutLock,
	OptOutReceiptSource,
	OptOutRequest,
	OptOutResult,
	OptOutState,
} from '../protocol/opt-out.model';
import type { ConsentSession } from './types';

/** Minimum wait before asking someone who opted out to opt back in (366 days). */
const OPT_OUT_REPROMPT_WAIT_MS = 366 * 86_400_000;

/** Optional categories in canonical order. */
const OPTIONAL_CATEGORIES: readonly OptionalConsentCategory[] = [
	'analytics',
	'experience',
	'functionality',
	'marketing',
];

const CANONICAL_RIGHTS: readonly OptOutRight[] = [
	'sale',
	'share',
	'targeted_ads',
];

const ACTIVITY_TO_RIGHT: Readonly<Record<string, OptOutRight>> = {
	sale: 'sale',
	share: 'share',
	'targeted-ads': 'targeted_ads',
};

/** One exercised right or honored signal on the session mirror. */
interface HeldRow {
	readonly activity?: string;
	readonly at?: string;
	readonly firstSeenAt?: string;
	readonly optedBackInAt?: string;
	readonly requestId: string;
	readonly right: string;
	readonly scope: SessionScope;
}

const instant = (value: string | undefined): number | null => {
	if (!value) {
		return null;
	}
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
};

const localRequestIds = (session: ConsentSession): ReadonlySet<string> =>
	new Set(
		(
			(
				session.state as unknown as {
					readonly log?: readonly {
						readonly effective: boolean;
						readonly requestId: string;
					}[];
				}
			).log ?? []
		)
			.filter((entry) => entry.effective)
			.map((entry) => entry.requestId)
	);

/**
 * The session's opt-out state and receipt: web's `resolveSessionOptOut`.
 *
 * @param session - The contract-2 session, or `null`.
 * @param gpcActive - Whether Global Privacy Control is live on this device.
 * @returns The state; {@link EMPTY_OPT_OUT_STATE} without a policy.
 */
// oxlint-disable-next-line complexity -- Maps policy rights, exercised restrictions and signals to OptOutState, as web does.
export const resolveSessionOptOut = function resolveSessionOptOut(
	session: ConsentSession | null,
	gpcActive: boolean
): OptOutState {
	const policy = session?.policy;
	if (!session || !policy) {
		return EMPTY_OPT_OUT_STATE;
	}
	const available = policy.rights.length > 0;
	const targeted = new Set<string>();
	for (const right of policy.rights) {
		for (const target of right.targets) {
			targeted.add(target.purpose);
		}
	}
	for (const constraint of policy.constraints) {
		if (constraint.requirement === 'opt-out') {
			targeted.add(constraint.purpose);
		}
	}
	const categories = OPTIONAL_CATEGORIES.filter((category) =>
		targeted.has(category)
	).reverse();
	const decidingCategory = categories[0] ?? null;

	const rights = session.state.rights as readonly HeldRow[];
	const signals = (session.state.signals as readonly HeldRow[]).filter(
		(signal) =>
			signal.optedBackInAt === undefined &&
			policy.signals.some(
				(binding) =>
					binding.activity === signal.activity && binding.right === signal.right
			)
	);
	if (rights.length === 0 && signals.length === 0) {
		return { ...EMPTY_OPT_OUT_STATE, available, categories, decidingCategory };
	}

	const gpcLive = gpcActive && policy.signals.length > 0;
	const account =
		rights.some((row) => row.scope === 'known-person') ||
		signals.some((row) => row.scope === 'known-person');
	let lock: OptOutLock | null = null;
	if (gpcLive) {
		lock = 'gpc-active';
	} else if (account) {
		lock = 'held-by-account';
	}

	const local = localRequestIds(session);
	let source: OptOutReceiptSource = 'click';
	if (rights.length === 0) {
		source = 'gpc';
	} else if (
		account &&
		!rights.some((row) => row.scope === 'device' || local.has(row.requestId))
	) {
		source = 'account';
	}

	let at: number | null = null;
	let reference: string | null = null;
	let localAt: number | null = null;
	let localReference: string | null = null;
	const note = (iso: string | undefined, requestId: string) => {
		const ms = instant(iso);
		if (ms !== null && (at === null || ms >= at)) {
			at = ms;
			reference = requestId || null;
		} else if (reference === null && requestId) {
			reference = requestId;
		}
		if (
			local.has(requestId) &&
			requestId &&
			(localReference === null ||
				(ms !== null && (localAt === null || ms >= localAt)))
		) {
			localAt = ms;
			localReference = requestId;
		}
	};
	for (const row of rights) {
		note(row.at, row.requestId);
	}
	for (const row of signals) {
		note(row.firstSeenAt, row.requestId);
	}

	const byId = new Map<string, ClientPolicyRight>(
		policy.rights.map((right) => [right.id, right])
	);
	const mapped = new Set<OptOutRight>();
	const add = (activity: string | undefined) => {
		const right =
			activity === undefined ? undefined : ACTIVITY_TO_RIGHT[activity];
		if (right !== undefined) {
			mapped.add(right);
		}
	};
	for (const row of rights) {
		for (const activity of byId.get(row.right)?.activities ?? []) {
			add(activity);
		}
	}
	for (const row of signals) {
		add(row.activity);
		for (const activity of byId.get(row.right)?.activities ?? []) {
			add(activity);
		}
	}
	const latestAt: number | null = at;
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
		reference: localReference ?? reference,
		rights: CANONICAL_RIGHTS.filter((right) => mapped.has(right)),
		scope: account ? 'account' : 'browser',
		source,
		via: signals.length > 0 || lock === 'gpc-active' ? 'signal' : 'request',
	};
};

const sameList = (left: readonly string[], right: readonly string[]): boolean =>
	left.length === right.length &&
	left.every((item, index) => item === right[index]);

/**
 * Value equality for {@link OptOutState}, so a hook keeps one object while
 * nothing changed. Web's `sameOptOutState`.
 */
export const sameOptOutState = function sameOptOutState(
	left: OptOutState,
	right: OptOutState
): boolean {
	return (
		left === right ||
		(left.at === right.at &&
			left.available === right.available &&
			left.decidingCategory === right.decidingCategory &&
			left.honored === right.honored &&
			left.lock === right.lock &&
			left.optInPromptAllowedAt === right.optInPromptAllowedAt &&
			left.optedOut === right.optedOut &&
			left.reference === right.reference &&
			left.scope === right.scope &&
			left.source === right.source &&
			left.via === right.via &&
			sameList(left.categories, right.categories) &&
			sameList(left.rights, right.rights))
	);
};

/** `none`, the app's own UI, is `custom-ui` to the session. */
const sourceOf = (uiSource: SaveUISource | undefined): SessionCommandSource =>
	uiSource === undefined || uiSource === 'none' ? 'custom-ui' : uiSource;

const rightLinks = (session: ConsentSession): readonly EnvelopeControl[] =>
	session.envelope?.controls.filter(
		(control) => control.kind === 'right-link'
	) ?? [];

/**
 * `optOut()` under contract 2: exercise every right a right link offers and
 * the person has not exercised yet, in order. Web's `optOutAll`. The record
 * it answers names no rights, as a local record does before the backend
 * answers; `useOptOutState()` reads them off the session.
 *
 * @param session - The contract-2 session.
 * @param request - The surface the person used; default the app's own.
 * @returns `not-available` when the envelope offers no right link.
 */
export const optOutSession = async function optOutSession(
	session: ConsentSession,
	request: OptOutRequest = {}
): Promise<OptOutResult> {
	const links = rightLinks(session);
	if (links.length === 0) {
		return { ok: false, reason: 'not-available' };
	}
	const source = sourceOf(request.uiSource);
	const recordedAt = Date.now();
	let changed = false;
	for (const link of links) {
		for (const right of link.rights ?? []) {
			if (link.exercised?.includes(right) || link.disabled === true) {
				continue;
			}
			// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
			const result = await session.press(link.id, { right, source });
			changed ||= result.ok && result.acts.length > 0;
		}
	}
	const held = session.state.rights as readonly HeldRow[];
	const person = held.some((row) => row.scope === 'known-person');
	const device = held.some((row) => row.scope === 'device');
	let heldBy: OptOutRecord['heldBy'] = 'device';
	if (person && device) {
		heldBy = 'both';
	} else if (person) {
		heldBy = 'person';
	}
	return {
		changed,
		ok: true,
		optOut: { heldBy, method: 'button', recordedAt, rights: [] },
	};
};

/**
 * `optIn()` under contract 2: lift every exercised right, confirming a
 * two-step lift (the caller showed the opt-in confirmation). Web's
 * `optInAll`. A right a live signal holds is not lifted, and it lifts all
 * or none.
 *
 * @param session - The contract-2 session.
 * @param request - The surface the person used; default the app's own.
 * @returns `not-opted-out`, `gpc-active` or `held-by-account` when it lifted nothing.
 */
export const optInSession = async function optInSession(
	session: ConsentSession,
	request: OptOutRequest = {}
): Promise<OptInResult> {
	const held = rightLinks(session).filter(
		(control) => (control.exercised?.length ?? 0) > 0
	);
	if (held.length === 0) {
		return { ok: false, reason: 'not-opted-out' };
	}
	if (
		held.some((control) =>
			(control.exercised ?? []).some(
				(right) => session.liftRefusal(right) === 'signal-active'
			)
		)
	) {
		return { ok: false, reason: 'gpc-active' };
	}
	const options = { source: sourceOf(request.uiSource) };
	for (const link of held) {
		for (const right of link.exercised ?? []) {
			for (let attempt = 0; attempt < 2; attempt += 1) {
				const current = rightLinks(session).find((c) => c.id === link.id);
				if (!current?.exercised?.includes(right)) {
					break;
				}
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(link.id, {
					...options,
					lift: true,
					right,
				});
				if (!result.ok) {
					break;
				}
				if (result.confirmationRequired) {
					// oxlint-disable-next-line no-await-in-loop -- Step 2 follows step 1.
					const confirmed = await session.confirm(
						result.confirmationRequired.requestId,
						options
					);
					if (!confirmed.ok) {
						break;
					}
				}
			}
		}
	}
	return rightLinks(session).some(
		(control) => (control.exercised?.length ?? 0) > 0
	)
		? { ok: false, reason: 'held-by-account' }
		: { ok: true, optOut: null };
};
