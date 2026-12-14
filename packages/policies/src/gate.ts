/**
 * gate(o, resolved, state, delivered, at) (spec §3 gate, §10.7). An
 * operation runs only when every constraint on it holds (D1).
 */

import {
	compareExact,
	compareToExact,
	pickExact,
	toInstant,
	wireInstant,
} from './internal/calendar';
import type { ExactInstant } from './internal/calendar';
import {
	candidateGrants,
	decisionsFor,
	grantExpiry,
	indexDecisions,
} from './internal/decision-index';
import { compareInstants } from './period';
import type { Grant, Scope, SessionState } from './state';
import type {
	Activity,
	Actor,
	Constraint,
	Hash,
	Id,
	Instant,
	NoticeVersion,
	OperationKey,
	Purpose,
	ResolvedOperation,
	ResolvedPolicy,
} from './types';
import {
	declaredKey,
	isSyntheticKey,
	SETTINGS_LINK_NOTICE,
	syntheticKey,
} from './vocabulary';
import type { NoticeKind } from './wording';

export interface Deliveries {
	/**
	 * Delivery instant per notice version (`notice:…`, §10.4). Delivery in
	 * any language counts; a visible persistent link is delivery.
	 */
	notices: Readonly<Record<Hash, Instant>>;
	/** Operations whose objection route was delivered. */
	objectionRoutes: readonly OperationKey[];
}

export interface GateInput {
	policy: ResolvedPolicy;
	state: SessionState;
	delivered: Deliveries;
	at: Instant;
	/** The scope whose notices count; defaults to `device`. */
	scope?: Scope;
	/**
	 * Semantics flags the client supports (D11). An operation requiring a
	 * flag outside it stays closed. Absent: every flag (the engine itself).
	 */
	semantics?: readonly string[];
	/**
	 * Optional consent-choice purpose scope for category-only, non-IAB policies.
	 * Read only by `firstLayer()` and `envelope()` to narrow consent controls
	 * (`accept-all`, `reject-all`, `purpose-switch`, and choice prompting).
	 * Ignored by `gate()` and ignored whenever the policy declares services or
	 * carries an `iab-tcf` adapter. Always includes `'necessary'` when supplied.
	 */
	choicePurposes?: readonly Purpose[];
}

export type GateReason =
	| { kind: 'right-exercised'; right: Id; scope: Scope }
	| {
			kind: 'signal-active';
			signal: 'gpc';
			activity: Activity;
			right: Id;
	  }
	| { kind: 'notice-undelivered'; notice: Id }
	| { kind: 'objection-route-undelivered'; operation: OperationKey }
	| { kind: 'objected'; operation: OperationKey }
	| { kind: 'migrated-denial'; operation: OperationKey }
	| { kind: 'no-grant'; purpose: Purpose; grantBy: Actor; activity?: Activity }
	| { kind: 'grant-expired'; purpose: Purpose; deadline: Instant }
	| { kind: 'grant-invalidated'; purpose: Purpose; before: Instant }
	| { kind: 'prohibited'; constraint: Constraint }
	| { kind: 'unknown-operation'; operation: OperationKey }
	| { kind: 'unsupported-semantics'; semantics: string };

export interface GateResult {
	open: boolean;
	reasons: readonly GateReason[];
	/**
	 * The earliest instant the outcome can change without a new act: a used
	 * grant's consentMax deadline or a notice's noticeRepeat deadline.
	 */
	nextChangeAt: Instant | null;
}

export const NOTICE_AT_COLLECTION = 'notice-at-collection';

interface PolicyIndex {
	operations: Map<OperationKey, ResolvedOperation>;
	constraints: Map<OperationKey, Constraint[]>;
	granularity: Map<Purpose, 'purpose' | 'operation'>;
}

const indexes = new WeakMap<ResolvedPolicy, PolicyIndex>();

/**
 * Consent per operation when vendors = choice or the purpose mixes
 * requirements across its site operations; else per purpose (spec §3).
 * A purpose with no declared services of its own has only its `purpose:<q>`
 * operation, which stays per purpose even when `vendors = choice`.
 */
export const purposeGranularity = function purposeGranularity(
	vendors: ResolvedPolicy['settings']['vendors'],
	operations: readonly ResolvedOperation[],
	constraints: ReadonlyMap<OperationKey, readonly Constraint[]>,
	purpose: Purpose
): 'purpose' | 'operation' {
	const siteOps = operations.filter(
		(op) =>
			!op.synthetic && !isSyntheticKey(op.key) && op.purposes.includes(purpose)
	);
	if (siteOps.length === 0) {
		return 'purpose';
	}
	if (vendors === 'choice') {
		return 'operation';
	}
	const signatures = new Set<string>();
	for (const op of siteOps) {
		const requirements = (constraints.get(op.key) ?? [])
			.filter((c) => c.purpose === purpose)
			.map((c) => c.requirement);
		signatures.add([...new Set(requirements)].sort().join(','));
	}
	return signatures.size > 1 ? 'operation' : 'purpose';
};

export const policyIndex = function policyIndex(
	policy: ResolvedPolicy
): PolicyIndex {
	const cached = indexes.get(policy);
	if (cached) {
		return cached;
	}
	const constraints = new Map<OperationKey, Constraint[]>();
	for (const c of policy.constraints) {
		constraints.set(c.operation, [...(constraints.get(c.operation) ?? []), c]);
	}
	const granularity = new Map<Purpose, 'purpose' | 'operation'>();
	for (const op of policy.operations) {
		for (const q of op.purposes) {
			if (!granularity.has(q)) {
				granularity.set(
					q,
					purposeGranularity(
						policy.settings.vendors,
						policy.operations,
						constraints,
						q
					)
				);
			}
		}
	}
	const index: PolicyIndex = {
		constraints,
		granularity,
		operations: new Map(policy.operations.map((o) => [o.key, o])),
	};
	indexes.set(policy, index);
	return index;
};

export const grantGranularity = function grantGranularity(
	policy: ResolvedPolicy,
	purpose: Purpose
): 'purpose' | 'operation' {
	return policyIndex(policy).granularity.get(purpose) ?? 'purpose';
};

/** D16: who may meet a constraint naming `actor`. */
export const actorMeets = function actorMeets(
	by: Grant['by'],
	actor: Actor
): boolean {
	switch (actor) {
		case 'guardian':
			return by === 'guardian';
		case 'self':
			return by === 'subject';
		default:
			return true;
	}
};

/** Which notice a version is of, by its id and placement (§10.4). */
export const noticeKind = function noticeKind(
	notice: NoticeVersion
): NoticeKind {
	if (notice.id === SETTINGS_LINK_NOTICE) {
		return 'settings-link';
	}
	return notice.placement === 'first-layer'
		? 'first-layer'
		: 'notice-at-collection';
};

/**
 * The settings link is shown, and its notice can be delivered, only when
 * that notice discloses a site operation (§5, §10.4).
 */
export const settingsLinkShown = function settingsLinkShown(
	policy: ResolvedPolicy,
	notice: NoticeVersion
): boolean {
	const { operations } = policyIndex(policy);
	return notice.operations.some(
		(key) => operations.get(key)?.synthetic === false
	);
};

/** The current version of a notice for the operation in the input's scope. */
export const currentNotice = function currentNotice(
	input: GateInput,
	kind: NoticeKind,
	key: OperationKey
): NoticeVersion | undefined {
	const scope = input.scope ?? 'device';
	return input.policy.notices.find(
		(n) =>
			noticeKind(n) === kind && n.scope === scope && n.operations.includes(key)
	);
};

/** The settings link carrying `key`'s notice was shown and seen (§10.4). */
const settingsLinkDelivered = function settingsLinkDelivered(
	input: GateInput,
	key: OperationKey
): boolean {
	const link = currentNotice(input, 'settings-link', key);
	return (
		link !== undefined &&
		settingsLinkShown(input.policy, link) &&
		input.delivered.notices[link.version] !== undefined
	);
};

/**
 * The first-layer notice carries `key`'s objection route when objections live
 * in settings (not on the first layer), the policy has a notice-or-higher
 * floor (so no `@settings-link` notice exists), and the first-layer notice
 * disclosing `key` was delivered (§10.4). The first layer shows the primary
 * settings link (Customize) that opens those objection switches.
 */
const firstLayerRouteDelivered = function firstLayerRouteDelivered(
	input: GateInput,
	key: OperationKey
): boolean {
	if (
		input.policy.settings.objectionPlacement === 'first-layer' ||
		(input.policy.settings.firstLayerFloor ?? 'none') === 'none'
	) {
		return false;
	}
	const notice = currentNotice(input, 'first-layer', key);
	return (
		notice !== undefined &&
		input.delivered.notices[notice.version] !== undefined
	);
};

/**
 * Whether the notice for `key` was delivered and is still current, the
 * instant it stops being current, and its id. A first-layer notice is
 * current under noticeRepeat; a settings-link notice, a persistent link,
 * while it is delivered (§10.4).
 */
const noticeStatus = function noticeStatus(
	input: GateInput,
	key: OperationKey
): { current: boolean; until: ExactInstant | null; id: Id } {
	const notice = currentNotice(input, 'first-layer', key);
	if (notice === undefined) {
		const link = currentNotice(input, 'settings-link', key);
		if (link !== undefined) {
			return {
				current: settingsLinkDelivered(input, key),
				id: link.id,
				until: null,
			};
		}
	}
	const id = notice?.id ?? 'first-layer';
	const deliveredAt =
		notice === undefined ? undefined : input.delivered.notices[notice.version];
	if (deliveredAt === undefined) {
		return { current: false, id, until: null };
	}
	const until = pickExact(
		deliveredAt,
		input.policy.settings.noticeRepeat ?? [],
		'earliest'
	);
	return {
		current: until === null || compareToExact(input.at, until) < 0,
		id,
		until,
	};
};

/** The notice at collection for `key` was delivered (§3 gate, D16). */
export const collectionNoticeDelivered = function collectionNoticeDelivered(
	input: GateInput,
	key: OperationKey
): boolean {
	if (input.policy.settings.noticeAtCollection !== true) {
		return true;
	}
	const notice = currentNotice(input, 'notice-at-collection', key);
	return (
		notice !== undefined &&
		input.delivered.notices[notice.version] !== undefined
	);
};

/**
 * Server-side delivery from the artifact (§10.4): every notice the policy
 * lists as a persistent link counts as delivered for every subject, except
 * a settings-link notice that discloses no site operation, which is never
 * shown.
 */
export const artifactDeliveries = function artifactDeliveries(
	policy: ResolvedPolicy,
	at: Instant
): Record<Hash, Instant> {
	return Object.fromEntries(
		policy.notices
			.filter(
				(n) =>
					n.placement === 'persistent-link' &&
					(noticeKind(n) !== 'settings-link' || settingsLinkShown(policy, n))
			)
			.map((n) => [n.version, at])
	);
};

/**
 * A site operation's route: delivered directly, by the visible settings link,
 * or by the first-layer notice when a notice-or-higher floor places objection
 * switches in settings (§10.4).
 */
const siteRouteDelivered = (input: GateInput, key: OperationKey): boolean =>
	input.delivered.objectionRoutes.includes(key) ||
	settingsLinkDelivered(input, key) ||
	firstLayerRouteDelivered(input, key);

const routeDelivered = function routeDelivered(
	input: GateInput,
	op: ResolvedOperation
): boolean {
	if (!op.synthetic) {
		return siteRouteDelivered(input, op.key);
	}
	// A synthetic operation's route counts when every site operation of its purpose has one (§10.7).
	const [purpose] = op.purposes;
	const site = input.policy.operations.filter(
		(o) => !o.synthetic && purpose !== undefined && o.purposes.includes(purpose)
	);
	const every =
		site.length > 0 && site.every((o) => siteRouteDelivered(input, o.key));
	const link = currentNotice(input, 'settings-link', op.key);
	if (link !== undefined) {
		// It has no switch of its own: the link delivers its route only when
		// the same notice discloses a site operation of its purpose (§10.4).
		return every && site.some((o) => link.operations.includes(o.key));
	}
	return (
		input.delivered.objectionRoutes.includes(op.key) ||
		every ||
		(site.length === 0 && firstLayerRouteDelivered(input, op.key))
	);
};

const objected = function objected(
	state: SessionState,
	op: ResolvedOperation
): boolean {
	return state.objections.some(
		(o) =>
			o.operation === op.key ||
			op.purposes.some((q) => o.operation === syntheticKey(q))
	);
};

/**
 * A later refusal answers a constraint: an ordinary refusal of the operation
 * or of the constraint's purpose answers every constraint on it; a separate
 * refusal answers only the separate constraint naming the same operation,
 * purpose and activity (D23).
 */
const refusedAfter = function refusedAfter(
	input: GateInput,
	grant: Grant,
	key: OperationKey,
	c: Constraint
): boolean {
	if (input.state.refusals.length === 0) {
		return false;
	}
	const purpose = syntheticKey(c.purpose);
	return (
		decisionsFor(input, key).refusals.some(
			(r) =>
				r.seq > grant.seq &&
				r.target === key &&
				(r.activity === undefined ||
					(c.separate && r.purpose === c.purpose && r.activity === c.activity))
		) ||
		(key !== purpose &&
			decisionsFor(input, purpose).refusals.some(
				(r) =>
					r.seq > grant.seq && r.target === purpose && r.activity === undefined
			))
	);
};

const grantCovers = function grantCovers(
	grant: Grant,
	key: OperationKey,
	c: Constraint,
	purposeKey: OperationKey | undefined
): boolean {
	if (grant.target !== key && grant.target !== purposeKey) {
		return false;
	}
	if (!actorMeets(grant.by, c.grantBy)) {
		return false;
	}
	return c.separate
		? grant.purpose === c.purpose && grant.activity === c.activity
		: grant.activity === undefined;
};

/**
 * A migrated vendor denial (D11) closes the operation under any non-exempt
 * requirement until a later effective grant naming that operation; a
 * purpose grant never clears it.
 */
export const migratedDenial = function migratedDenial(
	state: Pick<SessionState, 'grants' | 'refusals'>,
	op: ResolvedOperation,
	constraints: readonly Constraint[]
): boolean {
	if (constraints.every((c) => c.requirement === 'exempt')) {
		return false;
	}
	return state.refusals.some(
		(r) =>
			r.migrated === true &&
			r.target === op.key &&
			!state.grants.some(
				(g) => g.seq > r.seq && g.activity === undefined && g.target === op.key
			)
	);
};

/**
 * Exercised rights and active signal bindings that target the operation
 * (D1). A right blocks its targets; a signal binding blocks only its
 * right's targets with the binding's activity.
 */
export const blockedByRestrictions = function blockedByRestrictions(
	input: GateInput,
	key: OperationKey
): GateReason[] {
	const { policy, state } = input;
	const reasons: GateReason[] = [];
	for (const right of policy.rights) {
		if (!right.targets.some((t) => t.operation === key)) {
			continue;
		}
		for (const exercised of state.rights) {
			if (exercised.right === right.id) {
				reasons.push({
					kind: 'right-exercised',
					right: right.id,
					scope: exercised.scope,
				});
			}
		}
	}
	for (const signal of state.signals) {
		if (signal.optedBackInAt !== undefined) {
			continue;
		}
		const bound = policy.signals.some(
			(b) => b.activity === signal.activity && b.right === signal.right
		);
		const right = policy.rights.find((r) => r.id === signal.right);
		if (
			bound &&
			right?.targets.some(
				(t) => t.operation === key && t.activity === signal.activity
			)
		) {
			reasons.push({
				activity: signal.activity,
				kind: 'signal-active',
				right: signal.right,
				signal: 'gpc',
			});
		}
	}
	return reasons;
};

export const siteOperationBlockReason = function siteOperationBlockReason(
	input: GateInput,
	key: OperationKey
): GateReason | null {
	const blocked = blockedByRestrictions(input, key);
	if (blocked[0] !== undefined) {
		return blocked[0];
	}
	const prohibited = (
		policyIndex(input.policy).constraints.get(key) ?? []
	).find((c) => c.requirement === 'prohibited');
	if (prohibited !== undefined) {
		return { constraint: prohibited, kind: 'prohibited' };
	}
	return null;
};

const siteConsentOperations = function siteConsentOperations(
	policy: ResolvedPolicy,
	purpose: Purpose
): ResolvedOperation[] {
	const index = policyIndex(policy);
	return policy.operations.filter(
		(o) =>
			!o.synthetic &&
			!isSyntheticKey(o.key) &&
			(index.constraints.get(o.key) ?? []).some(
				(c) => c.purpose === purpose && c.requirement === 'consent'
			)
	);
};

const directConsentReason = function directConsentReason(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint
): { reason: GateReason | null; expiresAt: ExactInstant | null } {
	const { state, policy } = input;
	const purposeKey =
		state.grants.length > 0 &&
		!c.separate &&
		!op.synthetic &&
		grantGranularity(policy, c.purpose) === 'purpose'
			? syntheticKey(c.purpose)
			: undefined;
	let failure: GateReason | null = null;
	// The constraint holds until the last valid grant meeting it expires.
	let latest: ExactInstant | null = null;
	for (const grant of candidateGrants(input, op.key, purposeKey)) {
		if (
			!grantCovers(grant, op.key, c, purposeKey) ||
			refusedAfter(input, grant, op.key, c)
		) {
			continue;
		}
		const { deadline, expired } = grantExpiry(input, grant.at);
		if (deadline !== null && expired) {
			// At or before `at`, so within year 9999.
			failure = {
				deadline: wireInstant(deadline),
				kind: 'grant-expired',
				purpose: c.purpose,
			};
			continue;
		}
		const before = policy.settings.invalidateGrantsBefore?.[c.purpose];
		if (before !== undefined && compareInstants(grant.at, before) <= 0) {
			failure = { before, kind: 'grant-invalidated', purpose: c.purpose };
			continue;
		}
		if (deadline === null) {
			return { expiresAt: null, reason: null };
		}
		if (latest === null || compareExact(deadline, latest) > 0) {
			latest = deadline;
		}
	}
	if (latest !== null) {
		return { expiresAt: latest, reason: null };
	}
	if (failure !== null) {
		return { expiresAt: null, reason: failure };
	}
	const noGrant: GateReason & { kind: 'no-grant' } = {
		grantBy: c.grantBy,
		kind: 'no-grant',
		purpose: c.purpose,
	};
	if (c.separate) {
		noGrant.activity = c.activity;
	}
	return { expiresAt: null, reason: noGrant };
};

const siteConsentConstraints = function siteConsentConstraints(
	constraints: ReadonlyMap<OperationKey, readonly Constraint[]>,
	key: OperationKey,
	c: Constraint
): Constraint[] {
	const siteConstraints = (constraints.get(key) ?? []).filter(
		(sc) => sc.purpose === c.purpose && sc.requirement === 'consent'
	);
	const hasOrdinary = siteConstraints.some((sc) => !sc.separate);
	if (
		hasOrdinary &&
		c.grantBy !== 'person' &&
		!siteConstraints.some((sc) => !sc.separate && sc.grantBy === c.grantBy)
	) {
		return [...siteConstraints, c];
	}
	return siteConstraints;
};

const actorRank = (actor: Actor): number => {
	switch (actor) {
		case 'guardian':
			return 2;
		case 'self':
			return 1;
		default:
			return 0;
	}
};

const preferConsentFailure = function preferConsentFailure(
	existing: GateReason | null,
	incoming: GateReason
): GateReason {
	if (existing === null) {
		return incoming;
	}
	if (existing.kind === 'unsupported-semantics') {
		return existing;
	}
	if (incoming.kind === 'unsupported-semantics') {
		return incoming;
	}
	if (incoming.kind !== 'no-grant') {
		return existing;
	}
	if (
		existing.kind !== 'no-grant' ||
		actorRank(incoming.grantBy) > actorRank(existing.grantBy)
	) {
		return incoming;
	}
	return existing;
};

const firstUnsupportedSemantics = function firstUnsupportedSemantics(
	siteOp: ResolvedOperation,
	supported: ReadonlySet<string> | null
): GateReason | null {
	if (supported === null) {
		return null;
	}
	const missing = (siteOp.requires ?? []).find((flag) => !supported.has(flag));
	return missing === undefined
		? null
		: { kind: 'unsupported-semantics', semantics: missing };
};

const earliestExact = (
	current: ExactInstant | null,
	incoming: ExactInstant | null
): ExactInstant | null => {
	if (incoming === null) {
		return current;
	}
	if (current === null || compareExact(incoming, current) < 0) {
		return incoming;
	}
	return current;
};

const siteOpsConsentReason = function siteOpsConsentReason(
	input: GateInput,
	siteOps: readonly ResolvedOperation[],
	c: Constraint
): { reason: GateReason | null; expiresAt: ExactInstant | null } {
	const { constraints } = policyIndex(input.policy);
	const supported =
		input.semantics === undefined ? null : new Set(input.semantics);
	let allOpsOpen = true;
	let opsEarliest: ExactInstant | null = null;
	let opsFailure: GateReason | null = null;
	for (const siteOp of siteOps) {
		const unsupported = firstUnsupportedSemantics(siteOp, supported);
		if (unsupported !== null) {
			allOpsOpen = false;
			opsFailure = preferConsentFailure(opsFailure, unsupported);
		}
		// A migrated denial never replaces an earlier failure. With no grants,
		// the first service already fails, so scan refusals at most once here.
		if (
			opsFailure === null &&
			migratedDenial(
				decisionsFor(input, siteOp.key),
				siteOp,
				constraints.get(siteOp.key) ?? []
			)
		) {
			allOpsOpen = false;
			opsFailure = { kind: 'migrated-denial', operation: siteOp.key };
		}
		for (const sc of siteConsentConstraints(constraints, siteOp.key, c)) {
			const outcome = directConsentReason(input, siteOp, sc);
			if (outcome.reason === null) {
				opsEarliest = earliestExact(opsEarliest, outcome.expiresAt);
			} else {
				allOpsOpen = false;
				opsFailure = preferConsentFailure(opsFailure, outcome.reason);
			}
		}
	}
	if (allOpsOpen) {
		return { expiresAt: opsEarliest, reason: null };
	}
	return {
		expiresAt: null,
		reason: opsFailure ?? {
			grantBy: c.grantBy,
			kind: 'no-grant',
			purpose: c.purpose,
		},
	};
};

const consentReason = function consentReason(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint
): { reason: GateReason | null; expiresAt: ExactInstant | null } {
	if (
		!op.synthetic ||
		c.separate ||
		grantGranularity(input.policy, c.purpose) !== 'operation'
	) {
		return directConsentReason(input, op, c);
	}
	const allSiteOps = siteConsentOperations(input.policy, c.purpose);
	if (allSiteOps.length === 0) {
		return directConsentReason(input, op, c);
	}
	const siteOps = allSiteOps.filter(
		(siteOp) => siteOperationBlockReason(input, siteOp.key) === null
	);
	if (siteOps.length === 0) {
		const [firstLocked] = allSiteOps;
		return {
			expiresAt: null,
			reason: (firstLocked === undefined
				? null
				: siteOperationBlockReason(input, firstLocked.key)) ?? {
				grantBy: c.grantBy,
				kind: 'no-grant',
				purpose: c.purpose,
			},
		};
	}
	// Under per-operation granularity, a purpose's own synthetic gate holds
	// only while every non-locked consent-requiring operation of that purpose holds.
	// Only build an index for grants that multiple operations will check.
	// A batch from gateFor already carries its own index.
	const pass =
		siteOps.length > 1 && input.state.grants.length > 0
			? indexDecisions(input)
			: input;
	return siteOpsConsentReason(pass, siteOps, c);
};

const exactConstraintReasons = function exactConstraintReasons(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint
): { reasons: GateReason[]; expiresAt: ExactInstant | null } {
	switch (c.requirement) {
		case 'exempt':
		case 'opt-out':
			// Opt-out is enforced through rights and signal targets above (D1).
			return { expiresAt: null, reasons: [] };
		case 'notice': {
			const notice = noticeStatus(input, op.key);
			return {
				expiresAt: notice.current ? notice.until : null,
				reasons: notice.current
					? []
					: [{ kind: 'notice-undelivered', notice: notice.id }],
			};
		}
		case 'can-object': {
			const reasons: GateReason[] = [];
			const notice = noticeStatus(input, op.key);
			if (!notice.current) {
				reasons.push({ kind: 'notice-undelivered', notice: notice.id });
			}
			if (!routeDelivered(input, op)) {
				reasons.push({
					kind: 'objection-route-undelivered',
					operation: op.key,
				});
			}
			if (objected(input.state, op)) {
				reasons.push({ kind: 'objected', operation: op.key });
			}
			return { expiresAt: notice.current ? notice.until : null, reasons };
		}
		case 'consent': {
			const result = consentReason(input, op, c);
			return {
				expiresAt: result.expiresAt,
				reasons: result.reason ? [result.reason] : [],
			};
		}
		default:
			return {
				expiresAt: null,
				reasons: [{ constraint: c, kind: 'prohibited' }],
			};
	}
};

/**
 * Why one constraint on `op` doesn't hold (empty when it does), and when it
 * next stops holding (null when never, or past year 9999).
 */
export const constraintReasons = function constraintReasons(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint
): { reasons: GateReason[]; expiresAt: Instant | null } {
	const { reasons, expiresAt } = exactConstraintReasons(input, op, c);
	return {
		expiresAt: expiresAt === null ? null : toInstant(expiresAt),
		reasons,
	};
};

const dedupe = function dedupe(reasons: readonly GateReason[]): GateReason[] {
	const seen = new Set<string>();
	return reasons.filter((r) => {
		const key = JSON.stringify(r);
		if (seen.has(key)) {
			return false;
		}
		seen.add(key);
		return true;
	});
};

export const gate = function gate(
	key: OperationKey,
	input: GateInput
): GateResult {
	const index = policyIndex(input.policy);
	const op = index.operations.get(key);
	if (op === undefined) {
		return {
			nextChangeAt: null,
			open: false,
			reasons: [{ kind: 'unknown-operation', operation: key }],
		};
	}
	const constraints = index.constraints.get(key) ?? [];
	const reasons: GateReason[] = blockedByRestrictions(input, key);
	if (input.semantics !== undefined && op.requires !== undefined) {
		for (const flag of op.requires) {
			if (!input.semantics.includes(flag)) {
				reasons.push({ kind: 'unsupported-semantics', semantics: flag });
			}
		}
	}
	if (!collectionNoticeDelivered(input, key)) {
		reasons.push({
			kind: 'notice-undelivered',
			notice:
				currentNotice(input, 'notice-at-collection', key)?.id ??
				NOTICE_AT_COLLECTION,
		});
	}
	if (migratedDenial(decisionsFor(input, key), op, constraints)) {
		reasons.push({ kind: 'migrated-denial', operation: key });
	}
	let next: ExactInstant | null = null;
	for (const c of constraints) {
		const result = exactConstraintReasons(input, op, c);
		reasons.push(...result.reasons);
		if (
			result.expiresAt !== null &&
			(next === null || compareExact(result.expiresAt, next) < 0)
		) {
			next = result.expiresAt;
		}
	}
	const unique = reasons.length < 2 ? reasons : dedupe(reasons);
	// A deadline past year 9999 is later than every instant the gate can be
	// asked about, so no scheduled change (§2: instants have four-digit years).
	return {
		nextChangeAt: next === null ? null : toInstant(next),
		open: unique.length === 0,
		reasons: unique,
	};
};

export type HasTarget =
	| Purpose
	| { service: Id }
	| { service: Id; operation: Id };

/** D12: `has(purpose)` gates the synthetic operation; services gate their base operation. */
export const has = function has(target: HasTarget, input: GateInput): boolean {
	if (typeof target === 'string') {
		return gate(syntheticKey(target), input).open;
	}
	if ('operation' in target) {
		return gate(declaredKey(target.service, target.operation), input).open;
	}
	return gate(target.service, input).open;
};

/**
 * Advisory (§10.7): no exercised right and no active signal binding blocks
 * the activity. Gates stay the authority.
 */
export const allows = function allows(
	activity: Activity,
	input: GateInput
): boolean {
	const { policy, state } = input;
	const exercised = policy.rights.some(
		(right) =>
			right.activities.includes(activity) &&
			state.rights.some((r) => r.right === right.id)
	);
	// A saved signal blocks only while the current policy binds it (§3).
	const signalled = state.signals.some(
		(s) =>
			s.optedBackInAt === undefined &&
			s.activity === activity &&
			policy.signals.some(
				(b) => b.activity === s.activity && b.right === s.right
			)
	);
	return !exercised && !signalled;
};

/** Evaluate a batch of gates against one snapshot, grouping its decisions once. */
export const gateFor = function gateFor(input: GateInput) {
	const snapshot = indexDecisions(input);
	return (key: OperationKey): GateResult => gate(key, snapshot);
};

/** Every operation key the gate opens. */
export const allowedOperations = function allowedOperations(
	input: GateInput
): OperationKey[] {
	const evaluate = gateFor(input);
	return input.policy.operations
		.filter((o) => evaluate(o.key).open)
		.map((o) => o.key);
};
