import {
	envelope as buildEnvelope,
	firstLayer as engineFirstLayer,
} from '@inth/policies/envelope';
import type { Envelope, FirstLayer } from '@inth/policies/envelope';
import { gate } from '@inth/policies/gate';
import type { Deliveries, GateInput } from '@inth/policies/gate';
import { compareInstants } from '@inth/policies/period';
import { applyCommand } from '@inth/policies/state';
import type {
	Act,
	IneffectiveReason,
	Observed,
	Scope,
	SessionState,
} from '@inth/policies/state';
import type { OperationKey } from '@inth/policies/types';
import type { V3State, V3WireCommand } from '@inth/sdk-schema/v3';
import { emptyV3State } from '@inth/sdk-schema/v3-wire';

import type {
	ExperimentArmTheme,
	ExperimentAssignment,
} from '../../libs/experiment';
import { warnInDevelopment } from '../../libs/is-production';
import { canonicalChoicePurposes } from '../choice-purposes.model';
import type { ClientPolicy } from '../client-policy.model';
import { SUPPORTED_SEMANTICS } from '../client-policy.model';
import {
	applyExperimentLayoutToPolicy,
	buildSessionExperimentImpression,
	experimentLayoutConflict,
	persistSessionExperimentArm,
	sendSessionExperimentImpression,
} from '../experiment';
import type { ExperimentArmLayout } from '../experiment';
import {
	applyExternalGateDenial,
	externalDeliveries,
	externalEnvelope,
	withExternalPermissions,
} from '../external';
import type { QueuedAct } from '../outbox';
import { interleave, isMirrored, isOpen, isRestrictive } from '../outbox';
import {
	IDENTITY_TOKEN_REF,
	seedFromServer,
	serverDeliveries,
	serverSeqOf,
} from '../session-state.model';
import { readGpc, signalApplications } from '../signals/gpc';
import type { SessionView } from '../view';
import { localActs } from '../wire-command.model';
import {
	actsOf,
	answeredAll,
	belongs,
	currentObserved,
	diagnostic,
	failedHold,
	isDisposed,
	liftExpiry,
	mirrorable,
	openActs,
	ownStream,
	sdkName,
	shownFor,
	statusOf,
	timerOf,
	viewActs,
	viewForCurrentAge,
} from './session-core-helpers';
import { collides, readRecord, storedGen } from './session-storage';
import { persistRecord, syncFromOtherTabs } from './session-tabs';
import type {
	Core,
	SessionGateInput,
	SessionGateResult,
} from './session-types';
import { TWO_STEP_WINDOW_MS } from './session-types';

const capture = (act: QueuedAct, identified: boolean, observed: Observed) => ({
	identified,
	noticeId: act.noticeId ?? null,
	observed,
	observedSignals: act.observedSignals,
});

/**
 * The revision a queued act was built at, as the seeded mirror reads it:
 * its own captured `expectedRevision`, never the mirror's current one
 * (§3.4 rule 1, §3.9). Non-`pending:` revisions use the server's sequence
 * numbering directly (every seeded row carries its server `seq`). A
 * `pending:` reference to an act applied in this overlay stays as it is;
 * once that act settled on the server, `V3State` does not carry
 * `lastApplied`, so the mirror resolves it to that act's resulting revision
 * (from this tab's acknowledgement or from the row's server `seq`), else
 * `'root'`.
 */
const builtAt = function builtAt(
	core: Core,
	revision: string,
	open: Set<string>
): string {
	if (!revision.startsWith('pending:')) {
		return revision;
	}
	const ref = revision.slice('pending:'.length);
	if (open.has(ref)) {
		return revision;
	}
	const resulting = core.resulting.get(ref);
	if (resulting !== undefined) {
		return resulting;
	}
	const seq = serverSeqOf(core.server, ref);
	return seq === null ? 'root' : `r${seq}`;
};

/**
 * Whether a step 2 names step 1's resulting revision (api.md §4.6): as
 * `pending:` while step 1 is unanswered, else the revision step 1's answer
 * gave. Without that answer (step 1 from another device) the server's
 * current revision stands for it, as the seeded pending lift assumes.
 */
const expectsStepOne = function expectsStepOne(
	core: Core,
	command: V3WireCommand
): boolean {
	const expected = command.expectedRevision;
	if (expected === `pending:${command.requestId}`) {
		return true;
	}
	const known =
		[...core.lifts.values()].find((m) => m.requestId === command.requestId)
			?.resultingRevision ?? core.resulting.get(command.requestId);
	return expected === (known ?? core.server?.revision ?? 'root');
};

/**
 * Engine acts for a queued act, expecting the revision and observation it
 * was built at. Seeded rows carry the server's `seq` and `requestId`, so
 * `act.observed` passes straight through without remapping and `pending`
 * matches by `requestId`.
 */
const overlayActs = function overlayActs(
	core: Core,
	state: SessionState,
	act: QueuedAct,
	open: Set<string>
): Act[] {
	const { command } = act;
	let expected = builtAt(core, command.expectedRevision, open);
	if (command.step === 2 && expectsStepOne(core, command)) {
		// Step 2 expects step 1's resulting revision (§10.12).
		const pendingLift = state.pendingOptBackIns.find(
			(p) =>
				p.right === command.right &&
				p.scope === command.scope &&
				p.requestId === command.requestId
		);
		expected = pendingLift?.resultingRevision ?? expected;
	}
	const acts = localActs(
		command,
		capture(act, core.identityToken !== null, act.observed),
		expected
	);
	return acts.map((a) =>
		// The browser's account authority is the batch identity token (api.md §4.3 step 7).
		a.scope === 'known-person' &&
		core.identityToken !== null &&
		a.actor.authorization === undefined
			? {
					...a,
					actor: {
						...a.actor,
						authorization: { kind: 'account', ref: IDENTITY_TOKEN_REF },
					},
				}
			: a
	);
};

/** Operation keys and purposes an engine target names. */
const namedKeys = function namedKeys(act: Act): string[] {
	const { target } = act;
	switch (target.kind) {
		case 'operations':
			return [...target.operations];
		case 'purposes':
			return target.purposes.map((q) => `purpose:${q}`);
		case 'right':
			return [`right:${target.right}`];
		default:
			return [];
	}
};

/**
 * Whether the server state now answers an imported restriction (§3.8,
 * D11): it holds the same restriction, or a grant naming that target
 * recorded strictly after it. A choice on one operation of a purpose never
 * answers a refusal of the whole purpose. Until then the import keeps
 * applying, so a v3 refusal, opt-out or vendor denial is never dropped
 * (D13). The v3 projection is written so its own refusals read back as
 * answered (`projectionInstant`).
 */
const importAnswered = function importAnswered(
	server: V3State | null,
	act: Act
): boolean {
	if (server === null) {
		return false;
	}
	return namedKeys(act).every((key) => {
		if (key.startsWith('right:')) {
			return server.rights.some((r) => `right:${r.right}` === key);
		}
		return (
			server.refusals.some((r) => r.operation === key) ||
			server.grants.some(
				(g) =>
					g.operation === key &&
					g.activity === undefined &&
					compareInstants(g.at, act.occurredAt) > 0
			)
		);
	});
};

/**
 * An imported refusal of a whole purpose, less the operations of it the
 * server holds a grant of from after the refusal: that later choice stands
 * (§3.8). Its other operations stay refused; the purpose's own gate stays
 * closed for want of a grant (a refusal of it would close every operation).
 */
const narrowImport = function narrowImport(
	policy: ClientPolicy,
	server: V3State | null,
	act: Act
): Act {
	const { target } = act;
	if (
		server === null ||
		act.action !== 'refuse' ||
		target.kind !== 'purposes'
	) {
		return act;
	}
	const later = new Set(
		server.grants
			.filter(
				(g) =>
					g.activity === undefined && compareInstants(g.at, act.occurredAt) > 0
			)
			.map((g) => g.operation)
	);
	const ofPurpose = policy.operations.filter(
		(o) => !o.synthetic && o.purposes.some((q) => target.purposes.includes(q))
	);
	if (!ofPurpose.some((o) => later.has(o.key))) {
		return act;
	}
	return {
		...act,
		target: {
			kind: 'operations',
			operations: ofPurpose.filter((o) => !later.has(o.key)).map((o) => o.key),
		},
	};
};

/**
 * Whether the device state is older than a settlement or commit of this
 * stream that storage shows (a stale tab wrote the record, or a settlement
 * answer could not be committed): its grants don't count until `/state`
 * answers, restrictions still do.
 */
const deviceBehind = function deviceBehind(core: Core): boolean {
	if (core.transport === null) {
		return false;
	}
	const stored = readRecord(core);
	return (
		core.stateGen <
			Math.max(
				(core.tx ?? core.outbox).gen(ownStream(core)),
				// A page without IndexedDB takes no newer state another tab stored: it reads its own.
				core.outbox.detached ? 0 : storedGen(core, stored)
			) || collides(core, stored)
	);
};

/** Another tab settled a known-person act after this tab's known-person state was read. */
const personBehind = (core: Core): boolean =>
	core.transport !== null &&
	core.identityToken !== null &&
	core.personGen < (core.tx ?? core.outbox).personGen(ownStream(core));

/** The generation of the confirmed state's part for a scope. */
const genOf = (core: Core, scope: Scope): number =>
	scope === 'known-person' ? core.personGen : core.stateGen;

/**
 * Whether the confirmed state may lack what this tab knows of: acts it
 * keeps applied over it, or acts whose answer's state it could not take
 * (§2.3 rule 5). A known-person act waits only while an identity can read it.
 */
const awaitsRead = (core: Core): boolean =>
	[...core.retained.values()].some((act) => mirrorable(core, act)) ||
	[...core.unconfirmed.values()].some(
		(scope) => scope === 'device' || core.identityToken !== null
	) ||
	deviceBehind(core) ||
	personBehind(core);

const refetch = async function refetch(
	core: Core,
	scope: Scope
): Promise<void> {
	// Not inside the recompute that asked for it.
	await Promise.resolve();
	try {
		await core.hooks.fetchState(core, scope);
		core.hooks.recompute(core);
	} catch (error) {
		diagnostic(core, 'state-failed', error);
	}
};

/**
 * Asks once for a `/state` that holds acts settled without a state of
 * their generation, unless one is already out (its own check reruns it).
 */
const refetchState = function refetchState(core: Core): void {
	const now = core.clock.nowMs();
	if (core.transport === null || core.statePending > 0 || core.tx !== null) {
		return;
	}
	if (now < core.refetchAfter) {
		// Asked again once the pause ends while the read is still owed: nothing else may ask.
		const setTimer = timerOf(core);
		if (!core.refetchScheduled && setTimer !== null) {
			core.refetchScheduled = true;
			setTimer(() => {
				core.refetchScheduled = false;
				if (awaitsRead(core)) {
					refetchState(core);
				}
			}, core.refetchAfter - now);
		}
		return;
	}
	core.refetchAfter = now + 1000;
	void refetch(core, core.identityToken === null ? 'device' : 'known-person');
};

/**
 * Acts the mirror re-applies on the confirmed state, in queue order: open
 * acts, refused restrictive ones (§3.6 rule 4), and acknowledged acts whose
 * generation is newer than the state part of their scope (another tab
 * settled them and the state that holds them has not reached this tab).
 * Those are kept here until it does, and a fresh `/state` is asked for.
 * An act the server acknowledged as ineffective changed nothing there,
 * so it changes nothing here either (api.md §4.5).
 */
export const overlay = function overlay(core: Core): QueuedAct[] {
	const out: QueuedAct[] = [];
	const seen = new Set<string>();
	for (const act of viewActs(core)) {
		if (act.eventId !== undefined) {
			core.events.set(act.eventId, act.command.requestId);
		}
		// A refusal answered by acts another tab settled, or this tab did since, no longer applies (§3.6 rule 4).
		if (!mirrorable(core, act) || answeredAll(core, act, true)) {
			continue;
		}
		const key = act.command.idempotencyKey;
		if (
			act.status === 'acknowledged' &&
			act.effective !== false &&
			((act.ackGen ?? 0) > genOf(core, act.command.scope) ||
				core.unconfirmed.has(key))
		) {
			core.retained.set(key, act);
		}
		if (isMirrored(act) || core.retained.has(key)) {
			seen.add(key);
			out.push(act);
		}
	}
	const kept = [...core.retained.values()].filter((act) => {
		const key = act.command.idempotencyKey;
		if (
			(act.ackGen ?? 0) <= genOf(core, act.command.scope) &&
			!core.unconfirmed.has(key)
		) {
			core.retained.delete(key);
			return false;
		}
		return !seen.has(key) && mirrorable(core, act);
	});
	if (awaitsRead(core)) {
		refetchState(core);
	}
	// Applied in queue order, retained acts among the others (a restrictive act may have passed an older one);
	// unsaved acts come last, in the order this tab built them.
	const acts = [...kept, ...out];
	if (core.outbox.layout === 'tab') {
		// Per-tab documents: each tab's acts by its sequence, tabs by creation time (§3.7 rule 6).
		return [
			...interleave(acts.filter((a) => a.origin !== undefined)),
			...acts.filter((a) => a.origin === undefined),
		];
	}
	return acts.sort(
		(a, b) =>
			(a.seq ?? Number.POSITIVE_INFINITY) -
				(b.seq ?? Number.POSITIVE_INFINITY) || 0
	);
};

/**
 * Whether this session holds anything to persist in record v4: a prior stored
 * or explicit subject, signed-in state, confirmed server state, queued or
 * mirrored acts, imported/legacy restrictions, delivered notices, pending or
 * cancelled two-step lifts, or receipts. A fresh visitor who has made no
 * choice and sent no signal leaves no identifier in storage or cookies.
 */
const hasStateToPersist = (core: Core): boolean =>
	!core.minted ||
	core.identityToken !== null ||
	core.personState !== null ||
	core.deviceState !== null ||
	core.stateGen > 0 ||
	core.importRestrictions.length > 0 ||
	Object.keys(core.legacyDecisions).length > 0 ||
	Object.keys(core.deliveredNotices).length > 0 ||
	core.lifts.size > 0 ||
	core.cancelledOptBackIns.size > 0 ||
	core.actReceipts.size > 0 ||
	core.receiptKeys.size > 0 ||
	core.mirror.grants.length > 0 ||
	core.mirror.refusals.length > 0 ||
	core.mirror.objections.length > 0 ||
	core.mirror.rights.length > 0 ||
	core.mirror.signals.length > 0 ||
	core.mirror.pendingOptBackIns.length > 0 ||
	actsOf(core).some((a) => isMirrored(a) && belongs(core, a));

/**
 * Whether a recompute writes the stored record: never when the caller asked
 * not to, after a reset from another tab, while an external platform owns
 * consent (its permissions are never stored), or before there is any state to
 * remember.
 */
const shouldPersistAfterRecompute = (
	core: Core,
	options: { persist?: boolean },
	reset: boolean
): boolean =>
	options.persist !== false &&
	!reset &&
	core.externalPermissions === null &&
	hasStateToPersist(core);

export const syncMirror = function syncMirror(
	core: Core,
	policy: ClientPolicy
): void {
	const seed = seedFromServer(
		core.server ?? emptyV3State(),
		new Map([...core.lifts.values()].map((m) => [m.requestId, m]))
	);
	let state = seed;
	core.importRestrictions = core.importRestrictions.filter(
		(act) => !(core.stateConfirmed && importAnswered(core.server, act))
	);
	for (const act of core.importRestrictions) {
		({ state } = applyCommand(
			state,
			{
				...narrowImport(policy, core.server, act),
				expectedRevision: state.revisions.device,
				observed: { pending: [], revisions: { ...state.revisions } },
			},
			{ policy }
		));
	}
	const applied = new Set<string>();
	const pendingApplied: string[] = [];
	const pendingSeen = new Set<string>();
	core.localEffective.clear();
	core.localReasons.clear();
	// Replay unacknowledged acts against the server-seeded mirror. Because the
	// server's state answer does not list cleared restrictions, the mirror's
	// covering-restriction check is best effort; the server decides when the
	// batch arrives.
	for (const queued of overlay(core)) {
		let effective = false;
		let reason: IneffectiveReason | undefined;
		for (const act of overlayActs(core, state, queued, applied)) {
			const result = applyCommand(state, act, { policy });
			({ state } = result);
			effective ||= result.effective;
			reason ??= result.effective ? undefined : result.reason;
		}
		const { idempotencyKey, requestId } = queued.command;
		applied.add(requestId);
		if (
			effective &&
			isRestrictive(queued) &&
			(isOpen(queued) || core.retained.has(idempotencyKey)) &&
			!pendingSeen.has(requestId)
		) {
			pendingSeen.add(requestId);
			pendingApplied.push(requestId);
		}
		core.localEffective.set(idempotencyKey, effective);
		if (!effective && reason !== undefined) {
			core.localReasons.set(idempotencyKey, reason);
		}
	}
	core.mirror = state;
	core.mirrorPending = pendingApplied;
};

export const effectiveExperimentAssignment = (
	core: Core
): Readonly<ExperimentAssignment> | null =>
	core.experimentExcluded ? null : core.experimentAssignment;

export const effectiveExperimentTheme = (
	core: Core
): ExperimentArmTheme | undefined =>
	core.experimentExcluded ? undefined : core.experimentTheme;

export const effectiveExperimentLayout = (
	core: Core
): ExperimentArmLayout | undefined =>
	core.experimentExcluded ? undefined : core.experimentLayout;

/** Device-local delivery (§4.6): what this device showed, and what the server counted from its events. */
const deliveries = function deliveries(core: Core): Deliveries {
	return {
		notices: {
			...serverDeliveries(core.server),
			...core.deliveredNotices,
		},
		objectionRoutes: [...core.routes],
	};
};

/**
 * GPC blocks its bound activities as soon as it is observed (§3.9 rule 1),
 * before the `signal.applied` that records it is queued: that waits for the
 * server's bindings (the writer rule). A lifted binding not yet seen absent
 * is not applied again.
 */
const withObservedSignals = function withObservedSignals(
	core: Core,
	policy: ClientPolicy,
	state: SessionState,
	at: string
): SessionState {
	const applications = signalApplications(
		core.mirror,
		(core.options.readGpc ?? readGpc)(),
		policy
	);
	let next = state;
	for (const app of applications) {
		({ state: next } = applyCommand(
			next,
			{
				action: 'signal',
				actor: { type: 'subject' },
				expectedRevision: next.revisions.device,
				observed: { pending: [], revisions: { ...next.revisions } },
				occurredAt: at,
				requestId: `observed:${app.right}`,
				scope: 'device',
				source: 'signal',
				target: { bindings: app.bindings, kind: 'signal', signal: 'gpc' },
				verification: 'verified',
			},
			{ policy }
		));
	}
	return next;
};

export const gateInput = function gateInput(
	core: Core,
	policy: ClientPolicy,
	scope: Scope = 'device',
	mirror: SessionState = core.mirror
): GateInput {
	const at = core.clock.now();
	const behind = deviceBehind(core);
	// Grants of a part another tab has since changed stay closed until it is read again.
	const personStale = personBehind(core);
	const hidden = (s: Scope) =>
		core.awaiting.has(s) ||
		(s === 'device' && behind) ||
		(s === 'known-person' && personStale);
	const state =
		core.awaiting.size === 0 && !behind && !personStale
			? mirror
			: {
					...mirror,
					grants: mirror.grants.filter((g) => !hidden(g.scope)),
				};
	const observed = withObservedSignals(core, policy, state, at);
	const choicePurposes =
		core.choicePurposes === undefined
			? undefined
			: canonicalChoicePurposes(core.choicePurposes, core.view?.scriptRegistry);
	return {
		at,
		...(choicePurposes !== undefined && { choicePurposes }),
		delivered:
			core.externalPermissions === null
				? deliveries(core)
				: externalDeliveries(policy, at),
		policy,
		scope,
		// Operations requiring a flag this SDK lacks stay closed (D11, §10.12).
		semantics: SUPPORTED_SEMANTICS,
		state:
			core.externalPermissions === null
				? observed
				: withExternalPermissions(
						policy,
						observed,
						core.externalPermissions,
						at
					),
	};
};

const exemptOnly = (policy: ClientPolicy, key: OperationKey): boolean =>
	policy.constraints
		.filter((c) => c.operation === key)
		.every((c) => c.requirement === 'exempt');

/** A manifest or offline table's view past its `validUntil` (§3.10). */
const tableExpired = (core: Core): boolean =>
	core.viewValidUntil !== null &&
	core.clock.nowMs() > Date.parse(core.viewValidUntil);

/**
 * The view is for another age cell than the site's current input, or is an
 * offline table's past its validity: every gate is closed (§3.3, §3.10).
 */
export const ageHeld = (core: Core): boolean =>
	core.view !== null && (!viewForCurrentAge(core) || tableExpired(core));

/** Every operation's gate for `input`, under the session's holds. */
const gatesFor = function gatesFor(
	core: Core,
	policy: ClientPolicy,
	input: GateInput
): {
	gates: Map<OperationKey, SessionGateResult>;
	hold: SessionGateInput['hold'];
} {
	const gates = new Map<OperationKey, SessionGateResult>();
	const failed = failedHold(core);
	const ageHold = ageHeld(core);
	let hold: SessionGateInput['hold'] = null;
	if (ageHold) {
		hold = 'age';
	} else if (failed) {
		hold = 'failed';
	}
	for (const op of policy.operations) {
		const rawResult = gate(op.key, input);
		const result: SessionGateResult =
			core.externalPermissions === null
				? rawResult
				: applyExternalGateDenial(op, rawResult, core.externalPermissions);
		if (ageHold || (failed && !exemptOnly(policy, op.key))) {
			gates.set(op.key, {
				...result,
				open: false,
				reasons: [...result.reasons, { kind: 'policy-pending' }],
			});
		} else {
			gates.set(op.key, result);
		}
	}
	return { gates, hold };
};

const computeGates = function computeGates(
	core: Core,
	policy: ClientPolicy
): void {
	const input = gateInput(core, policy);
	const { gates, hold } = gatesFor(core, policy, input);
	core.gateInput = { hold, input };
	core.gates = gates;
};

/**
 * What the mirror and gates would be once `acts` are queued, without
 * queueing them: each act is applied to the current mirror as `syncMirror`
 * would replay it. Nothing on `core` changes.
 *
 * @returns The state and gates after the acts, and whether each act takes
 * effect here (with the reason when it doesn't), keyed by idempotency key.
 */
export const previewMirror = function previewMirror(
	core: Core,
	policy: ClientPolicy,
	acts: readonly QueuedAct[]
): {
	gates: Map<OperationKey, SessionGateResult>;
	outcomes: Map<string, { effective: boolean; reason?: IneffectiveReason }>;
	state: SessionState;
} {
	let state = core.mirror;
	const applied = new Set(openActs(core).map((a) => a.command.requestId));
	const outcomes = new Map<
		string,
		{ effective: boolean; reason?: IneffectiveReason }
	>();
	for (const queued of acts) {
		let effective = false;
		let reason: IneffectiveReason | undefined;
		for (const act of overlayActs(core, state, queued, applied)) {
			const result = applyCommand(state, act, { policy });
			({ state } = result);
			effective ||= result.effective;
			reason ??= result.effective ? undefined : result.reason;
		}
		applied.add(queued.command.requestId);
		outcomes.set(
			queued.command.idempotencyKey,
			!effective && reason !== undefined ? { effective, reason } : { effective }
		);
	}
	const { gates } = gatesFor(
		core,
		policy,
		gateInput(core, policy, 'device', state)
	);
	return { gates, outcomes, state };
};

/** The server envelope option's value: itself, or what its function returns. */
const serverEnvelopeOf = (option: unknown): unknown =>
	typeof option === 'function' ? (option as () => unknown)() : option;

export const currentFirstLayer = function currentFirstLayer(
	core: Core
): FirstLayer {
	const policy = core.view?.policy;
	// No first layer is offered for another age's view (§3.3), or while an external source owns consent.
	if (
		policy === undefined ||
		failedHold(core) ||
		ageHeld(core) ||
		core.externalPermissions !== null
	) {
		return 'none';
	}
	return engineFirstLayer(gateInput(core, policy));
};

export const envelopeFor = function envelopeFor(
	core: Core,
	scope: Scope
): Envelope | null {
	const policy = core.view?.policy;
	if (policy === undefined) {
		return null;
	}
	const cached = core.envelopes.get(scope);
	if (cached) {
		return cached;
	}
	const observed = currentObserved(core);
	const envelopePolicy = applyExperimentLayoutToPolicy(
		policy,
		effectiveExperimentLayout(core)
	);
	const built = buildEnvelope(
		{
			...gateInput(core, policy, scope),
			policy: envelopePolicy,
			view: {
				scope,
				signalsPresent: (core.options.readGpc ?? readGpc)(),
				viewRevision: core.server?.revision ?? 'root',
			},
		},
		scope === 'device'
			? serverEnvelopeOf(core.options.serverEnvelope)
			: undefined
	);
	const env =
		core.externalPermissions === null ? built : externalEnvelope(built);
	core.envelopes.set(scope, env);
	core.envelopeObserved.set(env, observed);
	return env;
};

/** Exclude the visitor from the experiment when the assigned layout arm conflicts with the resolved policy's settings. */
export const syncExperimentExclusion = function syncExperimentExclusion(
	core: Core,
	policy: ClientPolicy
): void {
	const assignment = core.experimentAssignment;
	if (assignment === null || core.experimentLayout === undefined) {
		core.experimentExcluded = false;
		core.experimentExcludedPolicyHash = null;
		return;
	}
	if (ageHeld(core) || failedHold(core)) {
		return;
	}
	if (core.experimentExcludedPolicyHash === policy.hash) {
		core.experimentExcluded = true;
		return;
	}
	const conflict = experimentLayoutConflict(
		core.experimentLayout,
		policy,
		currentFirstLayer(core)
	);
	core.experimentExcluded = conflict !== null;
	core.experimentExcludedPolicyHash = conflict === null ? null : policy.hash;
	if (conflict === null) {
		return;
	}
	const warnKey = `${assignment.id}\u0000${assignment.arm}\u0000${policy.hash}`;
	if (core.experimentConflictWarned.has(warnKey)) {
		return;
	}
	core.experimentConflictWarned.add(warnKey);
	diagnostic(core, 'experiment-arm-excluded', {
		arm: assignment.arm,
		id: assignment.id,
		policy: policy.hash,
		reason: conflict,
	});
	warnInDevelopment(
		`[inth] Experiment "${assignment.id}" arm "${assignment.arm}" cannot run under this policy (${conflict}). Falling back to the default presentation and excluding this visitor from the experiment.`
	);
};

/** Persist an Inth-picked arm and send one detached impression per (experiment, arm) on first-layer display. */
const reportExperimentFirstLayer = function reportExperimentFirstLayer(
	core: Core
): void {
	const assignment = effectiveExperimentAssignment(core);
	if (
		assignment === null ||
		!core.phase.matches('ready') ||
		core.view === null
	) {
		return;
	}
	const key = `${assignment.id}\u0000${assignment.arm}`;
	if (core.experimentReported.has(key) || currentFirstLayer(core) === 'none') {
		return;
	}
	core.experimentReported.add(key);
	if (!core.experimentStored && !core.test) {
		core.experimentStored = true;
		persistSessionExperimentArm(assignment, {
			storage: core.options.storage,
			storageConfig: core.options.storageConfig,
		});
	}
	sendSessionExperimentImpression(
		core.transport,
		buildSessionExperimentImpression({
			assignment,
			property: core.property,
			sdk: sdkName(core),
			shown: shownFor(core),
			subjectId: core.subjectId,
		}),
		{
			isDisposed: () => isDisposed(core),
			onWarn: (error) => {
				if (isDisposed(core) || core.experimentImpressionWarned) {
					return;
				}
				core.experimentImpressionWarned = true;
				diagnostic(core, 'impression-rejected', {
					code: error.code,
					experiment: { arm: assignment.arm, id: assignment.id },
					reason: error.reason,
					status: error.status,
				});
				warnInDevelopment(
					`[inth] Experiment impression for "${assignment.id}" (${assignment.arm}) was rejected (HTTP ${error.status}${error.code ? ` ${error.code}` : ''}).`
				);
			},
		}
	);
};

/** When an offline or manifest table view stops holding. */
const tableDeadlines = function tableDeadlines(core: Core): string[] {
	if (core.viewValidUntil !== null && !tableExpired(core)) {
		// Just past it: the table holds through `validUntil` itself.
		return [new Date(Date.parse(core.viewValidUntil) + 1).toISOString()];
	}
	return [];
};

const scheduleDeadline = function scheduleDeadline(core: Core): void {
	const setTimer = timerOf(core);
	if (setTimer === null) {
		return;
	}
	const candidates = [...core.gates.values()].map((g) => g.nextChangeAt);
	// A step 1 stops waiting for its step 2 when its window closes.
	for (const memory of core.lifts.values()) {
		candidates.push(liftExpiry(memory));
	}
	// A step 1 known only from /state is listed from the mirror, so its window is timed from there too.
	for (const pending of core.mirror.pendingOptBackIns) {
		if (!core.cancelledOptBackIns.has(pending.requestId)) {
			candidates.push(
				new Date(Date.parse(pending.at) + TWO_STEP_WINDOW_MS).toISOString()
			);
		}
	}
	candidates.push(...tableDeadlines(core));
	// A deadline already passed was recomputed when its timer fired; scheduling it again would spin.
	// One at this instant still holds (a step 1 is listed through its last instant), so it stays.
	const now = core.clock.nowMs();
	let next: string | null = null;
	for (const at of candidates) {
		if (
			at !== null &&
			Date.parse(at) >= now &&
			(next === null || compareInstants(at, next) < 0)
		) {
			next = at;
		}
	}
	if (next === null) {
		core.deadline = null;
		return;
	}
	if (core.deadline?.at === next) {
		return;
	}
	const token = {};
	core.deadline = { at: next, token };
	const ms = Math.max(0, Date.parse(next) - core.clock.nowMs());
	// One timer, as `nextDeadline` today; long deadlines re-check daily. A
	// timer for a deadline since replaced does nothing.
	setTimer(
		() => {
			if (core.deadline?.token === token) {
				core.deadline = null;
				core.hooks.recompute(core);
				if (
					core.transport !== null &&
					tableExpired(core) &&
					core.phase.matches('ready')
				) {
					void core.hooks.refresh(core);
				}
			}
		},
		Math.min(ms + 1, 24 * 60 * 60 * 1000)
	);
};

/**
 * Keeps, per scope a facade reads, the envelope this page load first owed
 * its first layer on: the one a surface listening from the start opens its
 * banner on. A surface that attaches later (a lazily loaded banner) reads
 * it from `firstDueEnvelope`, so it shows the same prompt even when the
 * session has moved on since, as it does when it writes a Global Privacy
 * Control signal back right after it starts.
 */
const recordFirstDue = function recordFirstDue(
	core: Core,
	firstLayer: FirstLayer
): void {
	const policy = core.view?.policy.hash;
	// Not while the session still asks the server what this visitor chose:
	// a surface holds its banner until then (`awaitingFirstState`).
	if (
		policy === undefined ||
		firstLayer === 'none' ||
		core.firstStateAttempt === 'out' ||
		ageHeld(core)
	) {
		return;
	}
	for (const scope of core.dueScopes) {
		if (core.firstDue.get(scope)?.policy !== policy) {
			const envelope = envelopeFor(core, scope);
			if (envelope !== null && envelope.firstLayer !== 'none') {
				core.firstDue.set(scope, { envelope, policy });
			}
		}
	}
};

const sessionView = function sessionView(core: Core): SessionView {
	return {
		contract: core.contract,
		firstLayer: currentFirstLayer(core),
		held: ageHeld(core),
		pending: openActs(core).length,
		policy: core.view?.hashes.policy ?? null,
		revision: core.server?.revision ?? 'root',
		status: statusOf(core),
	};
};

export const notify = function notify(core: Core): void {
	const view = sessionView(core);
	recordFirstDue(core, view.firstLayer);
	for (const listener of core.listeners) {
		listener(view);
	}
};

export const recompute = function recompute(
	core: Core,
	options: {
		persist?: boolean;
		beforeNotify?: () => void;
	} = {}
): void {
	const reset = syncFromOtherTabs(core);
	const policy = core.view?.policy;
	if (policy === undefined) {
		core.gates = new Map();
		core.gateInput = null;
		core.envelopes.clear();
		notify(core);
		return;
	}
	syncMirror(core, policy);
	computeGates(core, policy);
	syncExperimentExclusion(core, policy);
	core.envelopes.clear();
	if (shouldPersistAfterRecompute(core, options, reset)) {
		persistRecord(core);
	}
	scheduleDeadline(core);
	core.hooks.watchOpenActs(core);
	reportExperimentFirstLayer(core);
	options.beforeNotify?.();
	notify(core);
};
