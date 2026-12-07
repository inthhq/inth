import type { Scope } from '@inth/policies/state';
import type { AgeInput } from '@inth/policies/types';
import { ageCell } from '@inth/policies/vocabulary';
import type { V3InitQuery, V3State } from '@inth/sdk-schema/v3';
import { emptyV3State, encodeAgeParam } from '@inth/sdk-schema/v3-wire';

import { readCookieValueFromHeader } from '../../libs/cookie/read-cookie-value-from-header';
import { warnInDevelopment } from '../../libs/is-production';
import type { StateScope } from '../../libs/run-fsm';
import { toPolicyView } from '../client-policy.model';
import { connectSessionExternalSource } from '../external';
import {
	decodeKeptInit,
	dropKeptInit,
	encodeKeptInit,
	readKeptInit,
} from '../kept-init';
import type { V3Records } from '../legacy-import.model';
import { importV3 } from '../legacy-import.model';
import { backoffMs } from '../outbox';
import { cookieRestrictions, readRecordV4Cookie } from '../record-v4.model';
import type { ConsentRequestError, V2View } from '../transport';
import { autoFlush, flushQuietly, queueSignals } from './session-acts';
import {
	commitState,
	diagnostic,
	isDisposed,
	isIdentityConflictError,
	isIdentityTokenError,
	isKnownPersonUnavailableError,
	isPoliciesUnconfiguredError,
	isRetryableStateError,
	isSubjectConflictError,
	movesPerson,
	openActs,
	ownStream,
	scopedTimer,
	setTimerOf,
	transact,
	unconfigured,
	unstoreAnswered,
	viewForCurrentAge,
	wait,
} from './session-core-helpers';
import {
	notify,
	recompute,
	syncExperimentExclusion,
	syncMirror,
} from './session-mirror';
import {
	failIdentityToken,
	markKnownPersonUnavailable,
	markPoliciesUnconfigured,
	rotateDeadSubject,
	tryRefreshIdentityToken,
} from './session-sending-errors';
import {
	dropStoredKeptInit,
	keptInitKeyOf,
	ownRecord,
	prune,
	readRecord,
	storedGen,
} from './session-storage';
import {
	aloneCommit,
	currentGen,
	finishClear,
	nextGen,
	persistAfter,
	persistRecord,
	shareCommit,
	sharedGen,
	storedRevisionAt,
	syncFromOtherTabs,
	syncStored,
} from './session-tabs';
import type { Core } from './session-types';
import {
	FIRST_STATE_RETRIES,
	STALE_STATE_RETRIES,
	START_SETTLE_MS,
} from './session-types';

/**
 * The age the client sends (§10.2): a known age widened outward to the
 * release's cells with the engine's `ageCell`. Before it has bounds it sends
 * the site's whole-year range and the server widens it. A range widened to
 * both ends open goes as `0-`: the wire has no fully open range (api.md
 * §3.1), and `0-` widens to the same cell.
 */
const wireAge = function wireAge(
	age: AgeInput,
	ageBounds: readonly number[] | null
): AgeInput {
	if (age === 'unknown' || ageBounds === null) {
		return age;
	}
	const cell = ageCell(age, ageBounds);
	return cell !== 'unknown' &&
		cell.atLeast === undefined &&
		cell.below === undefined
		? { atLeast: 0 }
		: cell;
};

const initQuery = function initQuery(core: Core): V3InitQuery {
	const ageBounds =
		core.view?.ageBounds ?? core.record.context?.ageBounds ?? null;
	const query: V3InitQuery = {
		age: encodeAgeParam(wireAge(core.age, ageBounds)),
	};
	if (core.options.registration) {
		query.b = core.options.registration;
	}
	if (core.language) {
		query.lang = core.language;
	}
	return query;
};

const applyInit = function applyInit(
	core: Core,
	init: V2View,
	anchor = true
): void {
	if (anchor) {
		core.clock.anchor(init.serverTime);
		// The live timer was measured on the old anchor.
		core.deadline = null;
	}
	core.view = toPolicyView(init);
	core.viewValidUntil = init.validUntil ?? null;
	const { coverage } = core.view.policy;
	if (coverage.status === 'fallback' || coverage.status === 'unknown') {
		diagnostic(core, 'coverage-gap', coverage);
	}
};

const hasStoredChoice = (core: Core): boolean =>
	Object.keys(core.record.decisions).length > 0;

const KEPT_INIT_REFRESH_MS = 60 * 60 * 1000;

/** Keeps the last `/init` answer inline in record v4 once the visitor has a stored choice (D7). */
export const keepInit = function keepInit(core: Core): void {
	if (
		core.lastInit === null ||
		core.lastInitKept ||
		core.test ||
		!hasStoredChoice(core)
	) {
		return;
	}
	const next = encodeKeptInit(
		keptInitKeyOf(core),
		core.lastInit.view,
		core.lastInit.offsetMs,
		core.clock.wallMs()
	);
	core.keptInit = next;
	dropKeptInit(core.store);
	if (core.phase.matches('starting')) {
		return;
	}
	core.lastInitKept = true;
	const stored = readRecord(core);
	if (
		core.store === null ||
		core.outbox.detached ||
		!ownRecord(core, stored) ||
		Object.keys(stored.decisions).length === 0
	) {
		return;
	}
	const prev = stored.keptInit;
	if (
		prev !== undefined &&
		prev.k === next.k &&
		prev.view.validUntil === next.view.validUntil &&
		prev.view.policy.hash === next.view.policy.hash &&
		next.t - prev.t < KEPT_INIT_REFRESH_MS
	) {
		return;
	}
	persistRecord(core);
};

/**
 * A returning visitor's session starts from the answer the last page kept
 * (D7), before `/init` answers: its view, and its clock on the server's
 * timeline from the kept offset, so a consent that expired while the
 * visitor was away is expired now. A copy past its `validUntil` is not
 * used. Returns whether the session started from one.
 */
const startFromKeptInit = function startFromKeptInit(core: Core): boolean {
	if (
		core.transport === null ||
		core.test ||
		core.view !== null ||
		!hasStoredChoice(core)
	) {
		return false;
	}
	const key = keptInitKeyOf(core);
	const wallMs = core.clock.wallMs();
	const kept =
		decodeKeptInit(core.keptInit, key, wallMs) ??
		readKeptInit(core.store, key, wallMs);
	if (kept === undefined) {
		return false;
	}
	applyInit(core, kept.view, false);
	core.clock.anchor(
		new Date(core.clock.wallMs() + kept.offsetMs).toISOString()
	);
	core.deadline = null;
	return true;
};

/**
 * One `/init`. Only the latest request's answer is applied, so a slower
 * answer for an earlier age or language never replaces the view (§3.3).
 * Returns false when a later request superseded this one, or the session
 * was disposed meanwhile.
 */
const runInit = async function runInit(core: Core): Promise<boolean> {
	core.initSeq += 1;
	const seq = core.initSeq;
	const query = initQuery(core);
	const age = JSON.stringify(core.age);
	const { language } = core;
	if (core.transport === null) {
		const { policy } = core.options;
		if (policy === undefined) {
			throw new TypeError('An offline session needs `policy`');
		}
		// The bundled policy is current only for the age cell it was resolved for (§3.3).
		// Its serverTime is fixed, so only the first apply anchors the clock.
		applyInit(
			core,
			typeof policy === 'function' ? policy(query) : policy,
			core.view === null
		);
		return true;
	}
	let init: V2View;
	try {
		init = await core.transport.init(query);
	} catch (error) {
		if (seq !== core.initSeq || isDisposed(core)) {
			return false;
		}
		throw error;
	}
	// A later request owns the view; after `dispose()` nothing does.
	if (seq !== core.initSeq || isDisposed(core)) {
		return false;
	}
	applyInit(core, init);
	core.lastInit = {
		offsetMs: Date.parse(init.serverTime) - core.clock.wallMs(),
		view: init,
	};
	core.lastInitKept = false;
	keepInit(core);
	core.initAge = age;
	core.initLanguage = language;
	return true;
};

/** Hosted: the view answers the site's current age and language (§3.3). */
const viewCurrent = (core: Core): boolean =>
	core.transport === null ||
	(viewForCurrentAge(core) && core.initLanguage === core.language);

/** `/init` until the view answers the inputs the site set while each was in flight. */
const initForCurrentInputs = async function initForCurrentInputs(
	core: Core
): Promise<void> {
	while (!viewCurrent(core) && !isDisposed(core)) {
		// oxlint-disable-next-line no-await-in-loop -- Each change needs its own answer, in order.
		await runInit(core);
	}
};

/** Handles a `/state` failure and returns whether the caller may retry it. */
const handleStateError = function handleStateError(
	core: Core,
	error: unknown
): boolean {
	if (isPoliciesUnconfiguredError(error)) {
		markPoliciesUnconfigured(core, 'state', error);
		recompute(core);
		return false;
	}
	if (isKnownPersonUnavailableError(error)) {
		markKnownPersonUnavailable(core, error);
		recompute(core);
		return false;
	}
	if (isIdentityConflictError(error)) {
		diagnostic(core, 'identity-conflict', {
			code: error.code,
			status: error.status,
		});
		warnInDevelopment(
			'Inth: this person was erased and can no longer read or record consent.'
		);
		return false;
	}
	diagnostic(core, 'state-failed', error);
	return isRetryableStateError(error);
};

const handleStateTokenError = async function handleStateTokenError(
	core: Core,
	seq: number,
	tokenRefreshed: boolean,
	identity: string | null,
	error: ConsentRequestError,
	retryWithToken: (fresh: string) => Promise<void>
): Promise<void> {
	if (!tokenRefreshed && identity !== null && seq === core.stateSeq) {
		const fresh = await tryRefreshIdentityToken(core, identity);
		if (fresh !== null && seq === core.stateSeq && !isDisposed(core)) {
			await retryWithToken(fresh);
			return;
		}
	}
	if (identity !== null && identity === core.identityToken) {
		failIdentityToken(core, error);
	} else {
		core.awaiting.delete('known-person');
	}
	recompute(core);
};

const handleStateCatch = async function handleStateCatch(
	core: Core,
	body: { subjectId: string; property: string | null; identityToken?: string },
	ctx: {
		attempt: number;
		clearGen: number;
		identity: string | null;
		seq: number;
		tokenRefreshed: boolean;
	},
	error: unknown,
	retryWithToken: (fresh: string) => Promise<void>
): Promise<boolean> {
	if (isIdentityTokenError(error)) {
		await handleStateTokenError(
			core,
			ctx.seq,
			ctx.tokenRefreshed,
			ctx.identity,
			error,
			retryWithToken
		);
		return false;
	}
	if (isSubjectConflictError(error)) {
		await rotateDeadSubject(core, body.subjectId, ctx.clearGen, error);
		recompute(core);
		return false;
	}
	return (
		handleStateError(core, error) &&
		ctx.attempt < 3 &&
		ctx.seq === core.stateSeq
	);
};

/**
 * `/state` with up to three attempts on failure; on failure unconfirmed
 * grants keep not counting. An answer to a request that a later `/state`
 * request (a later `identify()`) superseded is dropped unread. The answer
 * is committed only if no clear, settlement or other state commit of this
 * stream happened since the request went out (the generation it captured
 * is still current); otherwise it may predate that change, so it is
 * dropped and read again.
 */
const requestState = async function requestState(
	core: Core,
	scope: Scope,
	body: { subjectId: string; property: string | null; identityToken?: string },
	attempt: number,
	seq = core.stateSeq + 1,
	stale = 0,
	tokenRefreshed = false
): Promise<void> {
	if (core.transport === null || unconfigured(core)) {
		return;
	}
	core.stateSeq = seq;
	const { clearGen, localGen } = core;
	// Generations are numbered within the clear storage holds: once another clear is stored (this tab's own, not
	// stored yet, too) a later commit may take the same number, which then no longer orders it after this read.
	const storedClear = core.outbox.clearGen();
	const gen = sharedGen(core);
	const base = storedRevisionAt(core, readRecord(core), gen);
	const identity = body.identityToken ?? null;
	let state: V3State;
	core.statePending += 1;
	try {
		state = await core.transport.state(body);
	} catch (error) {
		// The envelope until now knew no grant of this visitor. Surfaces held
		// their banner for this answer; they stop waiting, whatever a retry
		// brings.
		if (core.firstStateAttempt === 'out') {
			core.firstStateAttempt = 'settled';
			notify(core);
		}
		const retry = await handleStateCatch(
			core,
			body,
			{ attempt, clearGen, identity, seq, tokenRefreshed },
			error,
			(fresh) =>
				requestState(
					core,
					scope,
					{ ...body, identityToken: fresh },
					attempt,
					seq,
					stale,
					true
				)
		);
		if (retry) {
			await wait(core, backoffMs(attempt));
			if (seq === core.stateSeq && !isDisposed(core)) {
				await requestState(
					core,
					scope,
					body,
					attempt + 1,
					seq,
					stale,
					tokenRefreshed
				);
			}
		}
		return;
	} finally {
		core.statePending -= 1;
	}
	if (isDisposed(core)) {
		return;
	}
	// Answered: the commit below publishes the envelope the answer gives.
	core.firstStateAttempt = 'settled';
	if (seq !== core.stateSeq) {
		diagnostic(core, 'state-superseded');
		return;
	}
	let reset = false;
	const outcome = await transact(core, (tx) => {
		const stored = readRecord(core);
		reset = syncStored(core, tx.clearGen, stored);
		if (
			tx.clearGen > clearGen ||
			core.clearGen !== clearGen ||
			body.subjectId !== core.subjectId ||
			seq !== core.stateSeq
		) {
			return 'dropped';
		}
		const current = currentGen(core, tx, stored);
		if (
			current !== gen ||
			core.localGen !== localGen ||
			tx.clearGen !== storedClear
		) {
			return 'stale';
		}
		// The state storage already holds at its generation: reading it is no new commit, so the tab whose
		// write asked for this read is not sent to read again by it (§3.7 rule 6). Unless the read must move
		// the person generation: that takes a write.
		const held =
			!movesPerson(core, tx) &&
			ownRecord(core, stored) &&
			storedGen(core, stored) === current &&
			stored.revision === state.revision &&
			current >= Math.max(core.stateGen, core.personGen);
		const next = held ? current : nextGen(core, current);
		const before = { personGen: core.personGen, stateGen: core.stateGen };
		if (core.outbox.detached) {
			// Without IndexedDB this tab's outbox is in memory: `persistAfter` stores the generation.
			// Answers asked before this one are older.
			core.localGen += 1;
		} else if (held) {
			// Storage holds it already: nothing needs storing for it to stand, and this tab is no longer ahead.
			core.localAhead = false;
			core.aheadOf = null;
			unstoreAnswered(core, tx);
		} else {
			tx.setGen(ownStream(core), next);
			// Asked after every state this tab holds alone, so newer than them.
			shareCommit(core, tx, current, base);
		}
		commitState(core, state, next, identity);
		core.stateConfirmed = true;
		core.awaiting.delete(scope);
		if (scope === 'known-person') {
			core.awaiting.delete('device');
		}
		recompute(core, { persist: false });
		prune(
			core,
			tx,
			persistAfter(core, tx, stored, aloneCommit(core, next, before))
		);
		return 'committed';
	});
	if (outcome === 'dropped') {
		diagnostic(core, 'state-superseded');
		if (reset) {
			recompute(core, { persist: false });
		}
	} else if (outcome === 'stale') {
		diagnostic(core, 'state-stale');
		if (stale < STALE_STATE_RETRIES && seq === core.stateSeq) {
			await requestState(core, scope, body, attempt, seq, stale + 1);
		}
	}
};

export const fetchState = async function fetchState(
	core: Core,
	scope: Scope
): Promise<void> {
	if (core.transport === null) {
		core.awaiting.delete(scope);
		return;
	}
	const body: {
		subjectId: string;
		property: string | null;
		identityToken?: string;
	} = {
		property: core.property,
		subjectId: core.subjectId,
	};
	if (scope === 'known-person' && core.identityToken) {
		body.identityToken = core.identityToken;
	}
	await requestState(core, scope, body, 1);
};

const reportInitFailure = function reportInitFailure(
	core: Core,
	error: unknown
): void {
	if (isPoliciesUnconfiguredError(error)) {
		markPoliciesUnconfigured(core, 'init', error);
	} else {
		diagnostic(core, 'init-failed', error);
	}
};

const connectExternalIfConfigured = function connectExternalIfConfigured(
	core: Core
): boolean {
	if (
		core.options.consentSource !== undefined &&
		core.disconnectExternal === null
	) {
		core.disconnectExternal = connectSessionExternalSource(
			core.options.consentSource,
			{
				onFailure: (error) => diagnostic(core, 'external-source-failed', error),
				onPermissions: (permissions) => {
					core.externalPermissions = permissions;
					recompute(core, { persist: false });
				},
			}
		);
	}
	return core.externalPermissions !== null;
};

const readSharedRecordCookie = function readSharedRecordCookie(
	core: Core
): string | null {
	if (core.options.cookie === null) {
		return null;
	}
	if (core.cookie?.read) {
		return core.cookie.read(core.recordKey)?.trim() ?? null;
	}
	if (core.options.cookie !== undefined) {
		return null;
	}
	const doc = (globalThis as { document?: { cookie?: string } }).document;
	return readCookieValueFromHeader(doc?.cookie, core.recordKey)?.trim() ?? null;
};

const sharedCookieNeedsStateFetch = function sharedCookieNeedsStateFetch(
	core: Core,
	withoutMirror: boolean
): boolean {
	const raw = readSharedRecordCookie(core);
	if (raw === null || raw === '') {
		return false;
	}
	if (!core.sharedProperty && core.cookieDomain === '') {
		if (!withoutMirror || readRecord(core) !== null) {
			return false;
		}
		const read = readRecordV4Cookie(raw);
		return read.kind === 'read' && read.cookie.subjectId !== undefined;
	}
	if (withoutMirror) {
		return true;
	}
	const read = readRecordV4Cookie(raw);
	return read.kind !== 'read' || read.cookie.revision !== core.record.revision;
};

const hasV3 = (v3: V3Records | undefined): boolean =>
	v3 !== undefined && Boolean(v3.envelope || v3.vendors || v3.optOut);

const needsInitialStateFetch = (
	core: Core,
	external: boolean,
	withoutMirror: boolean
): boolean =>
	!external &&
	core.transport !== null &&
	((withoutMirror &&
		(core.options.subjectId !== undefined ||
			hasV3(core.options.v3) ||
			(!core.minted && core.serverDiscarded))) ||
		sharedCookieNeedsStateFetch(core, withoutMirror));

const startInitialStateFetch = (
	core: Core,
	external: boolean,
	withoutMirror: boolean
): Promise<void> | null => {
	const initialDeviceFetch = needsInitialStateFetch(
		core,
		external,
		withoutMirror
	);
	const initialPersonFetch =
		!external &&
		core.transport !== null &&
		core.identityToken !== null &&
		!core.knownPersonUnavailable;
	if (!initialDeviceFetch && !initialPersonFetch) {
		return null;
	}
	if (initialDeviceFetch) {
		core.awaiting.add('device');
		core.stateConfirmed = false;
	}
	if (initialPersonFetch) {
		core.awaiting.add('known-person');
	}
	core.firstStateAttempt = 'out';
	return fetchState(core, initialPersonFetch ? 'known-person' : 'device');
};

const needsDeviceStateFallback = (core: Core): boolean =>
	core.awaiting.has('device') &&
	!unconfigured(core) &&
	!isDisposed(core) &&
	core.identityToken === null;

/**
 * After the first `/init` failed: whether start-up goes on from the answer
 * the last page kept (an outage, D7). Otherwise it fails as before; a 404
 * (the project has no policies now) drops the kept answer too. Once the
 * `starting` state ended (a 404, or `dispose()`), start-up does not go on.
 */
const staysOnKeptInit = function staysOnKeptInit(
	core: Core,
	scope: StateScope,
	kept: boolean,
	error: unknown
): boolean {
	if (isDisposed(core)) {
		return false;
	}
	if (kept && !isPoliciesUnconfiguredError(error)) {
		diagnostic(core, 'init-failed', error);
		return scope.active;
	}
	if (kept) {
		core.view = null;
		core.viewValidUntil = null;
		dropStoredKeptInit(core);
	}
	// Read before `startFailed` ends the state, and with it the scope.
	const { active } = scope;
	if (active) {
		reportInitFailure(core, error);
		core.phase.send({ type: 'startFailed' });
	}
	if (active || kept) {
		recompute(core);
	}
	return false;
};

/**
 * Applies restriction codes from the shared record v4 cookie (`x=`) before
 * gates are first computed whenever this hostname has no local record or a
 * local record at another revision. Nothing is opened from grant bits; once
 * `/state` answers, `commitState` replaces `core.server`.
 */
const applySharedCookieRestrictions = function applySharedCookieRestrictions(
	core: Core
): void {
	if (
		core.externalPermissions !== null ||
		core.cookieDomain === '' ||
		core.view === null ||
		core.v3Void ||
		!core.cookie?.read
	) {
		return;
	}
	const read = readRecordV4Cookie(core.cookie.read(core.recordKey));
	if (read.kind === 'absent') {
		return;
	}
	const cookie = read.kind === 'read' ? read.cookie : null;
	if (
		cookie !== null &&
		core.deviceState !== null &&
		core.record.revision === cookie.revision
	) {
		return;
	}
	const restrictions = cookieRestrictions(cookie, core.view.policy);
	if (restrictions.length === 0) {
		return;
	}
	const base = core.server ?? emptyV3State();
	const at = core.clock.now();
	const rights = [...base.rights];
	const objections = [...base.objections];
	const signals = [...base.signals];
	// Called at a kept start and again after `/init`: an entry this already
	// added is not added twice.
	const fromCookie = (
		entry: { requestId: string; scope: string },
		scope: string
	) => entry.requestId === 'cookie' && entry.scope === scope;
	for (const restriction of restrictions) {
		if (restriction.kind === 'right') {
			if (
				rights.some(
					(r) =>
						r.right === restriction.right && fromCookie(r, restriction.scope)
				)
			) {
				continue;
			}
			rights.push({
				eventId: 'cookie',
				exercisedAt: at,
				requestId: 'cookie',
				right: restriction.right,
				scope: restriction.scope,
				seq: 0,
			});
		} else if (restriction.kind === 'object') {
			if (
				objections.some(
					(o) =>
						o.target === restriction.operation &&
						fromCookie(o, restriction.scope)
				)
			) {
				continue;
			}
			objections.push({
				at,
				eventId: 'cookie',
				requestId: 'cookie',
				scope: restriction.scope,
				seq: 0,
				target: restriction.operation,
			});
		} else {
			if (
				signals.some(
					(g) =>
						g.activity === restriction.activity &&
						g.right === restriction.right &&
						fromCookie(g, restriction.scope)
				)
			) {
				continue;
			}
			signals.push({
				activity: restriction.activity,
				firstSeenAt: at,
				optedBackInAt: null,
				optedBackInRevision: null,
				requestId: 'cookie',
				right: restriction.right,
				scope: restriction.scope,
				seq: 0,
				signal: 'gpc',
				status: 'active',
			});
		}
	}
	core.server = {
		...base,
		objections,
		rights,
		signals,
	};
};

/** Takes the clear generation IndexedDB holds; acts built under an older one are dropped (§3.7 rules 6–7). */
const observeEpoch = async function observeEpoch(core: Core): Promise<void> {
	if (core.epoch === null) {
		return;
	}
	try {
		const gen = await core.epoch.read();
		if (gen > core.outbox.clearGen()) {
			core.v3Void = true;
			core.outbox.observeClear(gen);
			// Stores the generation in this tab's document and finishes that clear's cleanup.
			await finishClear(core);
			recompute(core, { persist: false });
		}
	} catch (error) {
		diagnostic(core, 'epoch-failed', error);
	}
};

/**
 * Sends what start-up left open; the wait `start()` makes for the answer to
 * the acts it built itself (`signals`, its signal observations), so the
 * first view after it is the revision those acts made, not one a task later
 * that a press from it would find stale. Other open acts go as before,
 * without the wait. With timers the wait is bounded; then the view shows
 * them pending, as without a backend. Null when there is nothing to wait for.
 */
const settleStartUp = function settleStartUp(
	core: Core,
	signals: ReadonlySet<string>
): Promise<void> | null {
	if (
		core.transport === null ||
		core.options.autoFlush === false ||
		!openActs(core).some((a) => signals.has(a.command.idempotencyKey))
	) {
		autoFlush(core);
		return null;
	}
	const flushing = flushQuietly(core);
	if (setTimerOf(core) === null) {
		return flushing;
	}
	return Promise.race([flushing, wait(core, START_SETTLE_MS)]);
};

const importV3OnStart = function importV3OnStart(
	core: Core,
	withoutMirror: boolean
): void {
	core.v3Pending = false;
	// The import runs once per subject: its restrictions persist with the record until the server answers them.
	if (!core.options.v3 || !core.view || !withoutMirror || core.v3Void) {
		return;
	}
	const imported = importV3(core.options.v3, core.view.policy);
	const known = new Set(core.importRestrictions.map((a) => a.requestId));
	if (Object.keys(core.record.decisions).length === 0) {
		core.legacyDecisions = imported.legacyDecisions;
	}
	core.importRestrictions = [
		...core.importRestrictions,
		...imported.restrictions.filter((a) => !known.has(a.requestId)),
	];
};

const awaitInitialStateOnStart = async function awaitInitialStateOnStart(
	core: Core,
	scope: StateScope,
	statePromise: Promise<void>
): Promise<boolean> {
	// While `/state` is still in flight, gates count no grant of the subject
	// and apply every restriction known here.
	recompute(core);
	await statePromise;
	if (needsDeviceStateFallback(core) && scope.active) {
		await fetchState(core, 'device');
	}
	if (!scope.active) {
		return false;
	}
	try {
		// An input the site changed while `/state` was pending: no refresh ran for it.
		await initForCurrentInputs(core);
	} catch (error) {
		// As after a failed refresh: the view stays, and gates stay closed if it is another age's.
		if (scope.active) {
			reportInitFailure(core, error);
		}
	}
	return scope.active;
};

/**
 * Starts the session. A call while start-up runs waits for it instead of
 * running it twice. A call after start-up ended runs it again; one during a
 * refresh or after `dispose()` does nothing.
 */
export const start = function start(core: Core): Promise<void> {
	if (core.phase.matches('idle', 'startFailed', 'ready', 'failed')) {
		core.phase.send({ type: 'start' });
	} else if (!core.phase.matches('starting')) {
		return Promise.resolve();
	}
	return core.startUp;
};

/**
 * Start-up, owned by the `starting` state: once that state ends (a 404, or
 * `dispose()`), what is still in flight stops here and applies nothing more.
 */
export const startUp = async function startUp(
	core: Core,
	scope: StateScope
): Promise<void> {
	core.keptStart = false;
	const external = connectExternalIfConfigured(core);
	// Read before `/state` answers: its commit stores the record.
	const withoutMirror = core.record.server === null;
	const statePromise = startInitialStateFetch(core, external, withoutMirror);
	// Without Web Locks a clear may be in IndexedDB that storage does not show (its tab died before writing it).
	const epochRead = external ? Promise.resolve() : observeEpoch(core);
	// A returning visitor's gates act on the last page's answer until this one's arrives (D7).
	const kept = !external && startFromKeptInit(core);
	if (kept) {
		// Its status is `refreshing` until start-up ends.
		core.keptStart = true;
		// The gates a kept start computes are the first the page acts on: a
		// restriction another hostname left in the shared cookie holds in them.
		applySharedCookieRestrictions(core);
		recompute(core);
	}
	try {
		await runInit(core);
		await epochRead;
		// setAge() or setLanguage() while the first /init was in flight: gates wait for that answer.
		await initForCurrentInputs(core);
	} catch (error) {
		if (!staysOnKeptInit(core, scope, kept, error)) {
			return;
		}
		await epochRead;
	}
	if (!scope.active) {
		return;
	}
	importV3OnStart(core, withoutMirror);
	applySharedCookieRestrictions(core);
	if (
		statePromise !== null &&
		!(await awaitInitialStateOnStart(core, scope, statePromise))
	) {
		return;
	}
	// Sync the mirror and experiment exclusion so `queueSignals` sees the
	// server's bindings and any policy-excluded arm without emitting a
	// duplicate pre-started notification on the same microtask.
	syncFromOtherTabs(core);
	if (core.view?.policy !== undefined) {
		syncMirror(core, core.view.policy);
		syncExperimentExclusion(core, core.view.policy);
	}
	// Writer rule (§3.9): decide on `signal.applied` only once the mirror holds the server's bindings.
	const signals = external ? new Set<string>() : queueSignals(core);
	core.phase.send({ type: 'started' });
	recompute(core);
	if (external) {
		return;
	}
	await core.outbox.idle();
	if (isDisposed(core)) {
		return;
	}
	keepInit(core);
	const settling = settleStartUp(core, signals);
	if (settling !== null) {
		await settling;
	}
};

/**
 * Owned by `ready`: while the first `/state` read failed (`device` still
 * awaited), reads it again on a timer. Grants stay hidden and no signal is
 * recorded until it answers. Once every try failed, the device's own acts
 * count without it (`state-unconfirmed`); the record keeps the legacy
 * decisions and no v3 projection is written, as for any unconfirmed state.
 */
export const retryFirstState = function retryFirstState(
	core: Core,
	scope: StateScope,
	attempt: number
): void {
	if (
		!core.awaiting.has('device') ||
		core.transport === null ||
		core.statePending > 0
	) {
		return;
	}
	if (attempt > FIRST_STATE_RETRIES) {
		core.awaiting.delete('device');
		diagnostic(core, 'state-unconfirmed');
		recompute(core);
		return;
	}
	scopedTimer(
		core,
		scope,
		async () => {
			await fetchState(
				core,
				core.identityToken === null ? 'device' : 'known-person'
			);
			if (!scope.active) {
				return;
			}
			if (core.awaiting.has('device')) {
				retryFirstState(core, scope, attempt + 1);
				return;
			}
			queueSignals(core);
			recompute(core);
			autoFlush(core);
		},
		backoffMs(attempt)
	);
};

/**
 * Re-runs `/init`; while the view is for another age cell every gate stays
 * closed (§3.3), after a failure too. After a start-up that failed, runs
 * start-up again: `/init` alone would skip the rest of it.
 */
export const refresh = async function refresh(core: Core): Promise<void> {
	if (core.phase.matches('startFailed')) {
		await start(core);
		return;
	}
	if (!core.phase.matches('ready', 'refreshing', 'failed')) {
		return;
	}
	core.phase.send({ type: 'refresh' });
	recompute(core);
	try {
		if (!(await runInit(core))) {
			// A later refresh owns the status; after `dispose()` nothing does.
			return;
		}
		if (core.awaiting.size === 0) {
			// A binding the new policy requires applies before the view is published (§3.9).
			queueSignals(core);
		}
		core.phase.send({ type: 'refreshed' });
	} catch (error) {
		if (isPoliciesUnconfiguredError(error)) {
			markPoliciesUnconfigured(core, 'init', error);
		} else {
			diagnostic(core, 'init-failed', error);
			core.phase.send({ type: 'refreshFailed' });
		}
	}
	recompute(core);
};
