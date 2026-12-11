import { warnInDevelopment } from '../../libs/is-production';
import {
	isRecordV4CookieValue,
	resolveRecordKey,
	resolveStorageKeys,
	storageKeyFamilies,
} from '../../libs/storage-keys';
import {
	legacyReaders,
	preloadLegacyReaders,
	v3SubjectOf,
} from '../legacy-read/legacy-readers';
import type { OutboxTx } from '../outbox';
import type { StoredLift, StoredStateV4 } from '../record-v4.model';
import {
	decodeRecordV4,
	emptyRecordV4,
	hadDiscardedServer,
	readRecordV4Cookie,
} from '../record-v4.model';
import {
	actsOf,
	belongs,
	defaultCookie,
	defaultStorage,
	diagnostic,
	isDisposed,
	isTestSession,
	matchesSessionProperty,
	movesPerson,
	ofScope,
	ownStream,
	recordOfProperty,
	refreshServer,
	resolveSessionCookieDomain,
	resolveSessionProperty,
	transact,
	unstoreAnswered,
} from './session-core-helpers';
import {
	adoptEvents,
	loadReceipts,
	ownRecord,
	prune,
	readRecord,
	removeStale,
	storedGen,
	storedWrite,
	withReceipts,
	writeRecordTx,
} from './session-storage';
import type {
	AloneCommit,
	ConsentSessionOptions,
	Core,
	RecordWrite,
	StorageEventListener,
	StorageEventTarget,
} from './session-types';
import { TWO_STEP_WINDOW_MS } from './session-types';

/** The subject: the site's, else a v3 record's (§3.8 import), else the stored record's. */
const knownSubjectId = function knownSubjectId(
	options: ConsentSessionOptions
): string | undefined {
	const { v3 } = options;
	return (
		options.subjectId ??
		v3?.envelope?.subject?.subjectId ??
		v3?.vendors?.subject?.subjectId ??
		v3?.optOut?.subject?.subjectId
	);
};

/** Whether a stored record is this subject's on this property. */
const recordFits = function recordFits(
	core: Core,
	found: StoredStateV4,
	subjectId: string | undefined
): boolean {
	return (
		(subjectId === undefined || found.subject?.subjectId === subjectId) &&
		matchesSessionProperty(core, found.property)
	);
};

/**
 * One origin holds one property (§3.8): the record and the receipts stored
 * beside it are keyed by origin and subject only, so a second property on
 * the origin replaces the first one's record and lists its receipts.
 */
const warnOtherProperty = function warnOtherProperty(
	core: Core,
	found: StoredStateV4
): void {
	const { property } = core;
	if (matchesSessionProperty(core, found.property)) {
		return;
	}
	diagnostic(core, 'property-mismatch', { property, stored: found.property });
	warnInDevelopment(
		`[inth] This origin's consent record belongs to property ${JSON.stringify(found.property)}, not ${JSON.stringify(property)}. Use one property per origin: this session replaces that record, and receipts stored for the same subject are shared.`
	);
};

/**
 * Loads record v4; a record of another subject or property never seeds
 * this mirror, nor one from before the last clear (§3.7 rule 7). Returns
 * true when storage holds such a stale record.
 */
const resolveRestoredSubject = (
	core: Core,
	rawSubjectId: string | undefined,
	subjectId: string | undefined,
	stored: StoredStateV4 | null
): {
	effectiveStored: StoredStateV4 | null;
	minted: boolean;
	rotatedFrom: string | null;
	subjectId: string;
} => {
	const storedSubject = stored?.subject?.subjectId;
	const replacedStored =
		storedSubject === undefined
			? undefined
			: core.outbox.replacement(storedSubject);
	const storedRotated =
		replacedStored !== undefined && replacedStored !== storedSubject;
	let rotatedFrom: string | null = null;
	if (rawSubjectId !== undefined && subjectId !== rawSubjectId) {
		rotatedFrom = rawSubjectId;
	} else if (storedRotated) {
		rotatedFrom = storedSubject ?? null;
	}
	return {
		effectiveStored: storedRotated ? null : stored,
		minted:
			subjectId === undefined &&
			storedSubject === undefined &&
			replacedStored === undefined,
		rotatedFrom,
		subjectId: subjectId ?? replacedStored ?? storedSubject ?? core.uuid(),
	};
};

/** The key families a shared-domain subject is read from: the v3 key's. */
const sharedSubjectFamilies = (options: ConsentSessionOptions) =>
	storageKeyFamilies(
		resolveStorageKeys(
			options.v3StorageKey === undefined
				? options.storageConfig
				: { ...options.storageConfig, storageKey: options.v3StorageKey }
		)
	);

/**
 * Whether a session created with `options` would decode a shared-domain
 * cookie for its subject, which needs the legacy readers loaded. Not when
 * every such cookie is a v3 copy naming the subject of the record this
 * origin holds for the session's property: that subject is restored either
 * way, as a returning visitor's is after every choice.
 *
 * @internal
 */
const v4CookieSubjectFrom = (
	cookie: { read?: (name: string) => string | null },
	recordKey: string
): string | undefined => {
	const raw = cookie.read?.(recordKey);
	if (typeof raw !== 'string' || raw === '') {
		return undefined;
	}
	const read = readRecordV4Cookie(raw);
	return read.kind === 'read' ? read.cookie.subjectId : undefined;
};

const recordFitsOptions = (
	record: StoredStateV4 | null,
	options: ConsentSessionOptions
): boolean => {
	if (record === null) {
		return false;
	}
	const { defaultedFromHost, property, sharedDomain } = resolveSessionProperty(
		options.property,
		options.sharedProperty,
		options.storageConfig
	);
	return sharedDomain
		? record.property === property
		: record.property === undefined ||
				record.property === property ||
				(record.property === null && defaultedFromHost);
};

export const readsSharedCookieSubject = function readsSharedCookieSubject(
	options: ConsentSessionOptions
): boolean {
	const cookieDomain = resolveSessionCookieDomain(options);
	if (isTestSession(options) || cookieDomain === '') {
		return false;
	}
	const cookie =
		options.cookie === undefined ? defaultCookie(cookieDomain) : options.cookie;
	if (!cookie?.read) {
		return false;
	}
	const recordKey = resolveRecordKey(options.storageConfig);
	if (v4CookieSubjectFrom(cookie, recordKey) !== undefined) {
		return false;
	}
	const raws = sharedSubjectFamilies(options)
		.map((family) => cookie.read?.(family.consent))
		.filter(
			(raw): raw is string =>
				typeof raw === 'string' && raw !== '' && !isRecordV4CookieValue(raw)
		);
	if (raws.length === 0) {
		return false;
	}
	try {
		const store =
			options.storage === undefined ? defaultStorage() : options.storage;
		const record = decodeRecordV4(store?.getItem(recordKey) ?? null);
		const subjectId = record?.subject?.subjectId;
		return !(
			recordFitsOptions(record, options) &&
			subjectId !== undefined &&
			raws.every((raw) => v3SubjectOf(raw) === subjectId)
		);
	} catch {
		return true;
	}
};

/**
 * Reads a subject id from the record v4 cookie (`s=`) on any site when
 * localStorage is missing, or falls back to a legacy v3 / c15t cookie on a
 * shared cookie domain. Decoding a legacy cookie needs the legacy readers;
 * the session kernel loads them before it creates a session that would
 * (`readsSharedCookieSubject`).
 */
const readSharedCookieSubjectId = function readSharedCookieSubjectId(
	core: Core
): string | undefined {
	if (core.test || !core.cookie?.read) {
		return undefined;
	}
	const v4Raw = core.cookie.read(core.recordKey);
	if (typeof v4Raw === 'string' && v4Raw !== '') {
		const v4Read = readRecordV4Cookie(v4Raw);
		if (v4Read.kind === 'read' && v4Read.cookie.subjectId !== undefined) {
			return v4Read.cookie.subjectId;
		}
	}
	if (core.cookieDomain === '') {
		return undefined;
	}
	const now = core.clock.wallMs();
	for (const family of sharedSubjectFamilies(core.options)) {
		const raw = core.cookie.read(family.consent);
		if (
			raw === null ||
			raw === undefined ||
			raw === '' ||
			isRecordV4CookieValue(raw)
		) {
			continue;
		}
		const readers = legacyReaders.module;
		if (readers === undefined) {
			// The record's own subject is restored anyway when the cookie names it.
			if (readsSharedCookieSubject(core.options)) {
				diagnostic(core, 'legacy-readers-not-loaded', { key: family.consent });
				void preloadLegacyReaders();
			}
			return undefined;
		}
		const candidate = readers.decodeStoredConsentCandidate(
			readers.parseRawCookieCandidate(raw, family.consent, 'cookie'),
			now
		);
		if (candidate.status === 'valid' && candidate.record.subject?.subjectId) {
			return candidate.record.subject.subjectId;
		}
	}
	return undefined;
};

/**
 * Takes the step 1s a stored record lists as cancelled, dropping what this
 * tab remembers of them, and returns the step 1s it lists that are not.
 */
const storedStepOnes = function storedStepOnes(
	core: Core,
	stored: StoredStateV4
): [string, StoredLift][] {
	const lifts = Object.entries(stored.lifts ?? {});
	for (const [, memory] of lifts) {
		if (memory.cancelled === true) {
			core.cancelledOptBackIns.set(memory.requestId, memory.at);
		}
	}
	for (const [key, memory] of core.lifts) {
		if (core.cancelledOptBackIns.has(memory.requestId)) {
			core.lifts.delete(key);
		}
	}
	return lifts.filter(
		(entry): entry is [string, StoredLift] =>
			entry[1].cancelled !== true &&
			!core.cancelledOptBackIns.has(entry[1].requestId)
	);
};

/** Takes a stored record of this subject as the session's own. */
const adoptRecord = function adoptRecord(
	core: Core,
	stored: StoredStateV4,
	{ fenced = false }: { fenced?: boolean } = {}
): void {
	loadReceipts(core, stored, fenced);
	adoptEvents(core, stored);
	core.keptInit = stored.keptInit ?? null;
	core.record = withReceipts(core, stored);
	core.deviceState =
		stored.server === null ? null : ofScope(stored.server, 'device');
	core.stateGen = stored.stateGen ?? 0;
	refreshServer(core);
	core.importRestrictions = [...(stored.imported ?? [])];
	for (const [notice, entry] of Object.entries(stored.deliveries ?? {})) {
		core.deliveredNotices[notice] ??= entry.at;
	}
	const now = core.clock.nowMs();
	for (const [key, memory] of storedStepOnes(core, stored)) {
		if (now - memory.at <= TWO_STEP_WINDOW_MS && !core.lifts.has(key)) {
			core.lifts.set(key, { ...memory });
		}
	}
};

const restoreRecord = function restoreRecord(core: Core): boolean {
	const explicitSubjectId = knownSubjectId(core.options);
	const found = readRecord(core);
	if (found !== null) {
		warnOtherProperty(core, found);
	}
	const stale = found !== null && (found.clearGen ?? 0) < core.clearGen;
	const rawSubjectId =
		explicitSubjectId ??
		(stale || (found !== null && core.cookieDomain === '')
			? undefined
			: readSharedCookieSubjectId(core));
	const subjectId =
		rawSubjectId === undefined
			? undefined
			: (core.outbox.replacement(rawSubjectId) ?? rawSubjectId);
	const stored =
		found !== null && !stale && recordFits(core, found, subjectId)
			? found
			: null;
	const restored = resolveRestoredSubject(
		core,
		rawSubjectId,
		subjectId,
		stored
	);
	core.minted = restored.minted;
	core.serverDiscarded =
		restored.effectiveStored !== null &&
		hadDiscardedServer(restored.effectiveStored);
	core.subjectId = restored.subjectId;
	core.rotatedFrom = restored.rotatedFrom;
	adoptRecord(core, restored.effectiveStored ?? emptyRecordV4(), {
		fenced: stale,
	});
	return stale;
};

const adoptKeptInit = (core: Core, stored: StoredStateV4): void => {
	if (
		stored.keptInit !== undefined &&
		(core.keptInit === null || stored.keptInit.t > core.keptInit.t)
	) {
		core.keptInit = stored.keptInit;
	}
};

/**
 * Takes another tab's newer device state of this subject (its known-person
 * part never: that stays with the identity that read it), its receipts,
 * deliveries and imported restrictions.
 */
const adoptShared = function adoptShared(
	core: Core,
	stored: StoredStateV4
): void {
	loadReceipts(core, stored);
	adoptEvents(core, stored);
	adoptKeptInit(core, stored);
	for (const [notice, entry] of Object.entries(stored.deliveries ?? {})) {
		core.deliveredNotices[notice] ??= entry.at;
	}
	for (const [key, memory] of storedStepOnes(core, stored)) {
		const mine = core.lifts.get(key);
		if (mine?.requestId === memory.requestId) {
			mine.resultingRevision ??= memory.resultingRevision;
		} else if (mine === undefined || memory.at >= mine.at) {
			// A step 1 another tab pressed since replaces an older one this tab remembers.
			core.lifts.set(key, { ...memory });
		}
	}
	const known = new Set(core.importRestrictions.map((a) => a.requestId));
	core.importRestrictions = [
		...core.importRestrictions,
		...(stored.imported ?? []).filter((a) => !known.has(a.requestId)),
	];
	// A state this tab holds that storage doesn't may be newer than any stored one: refetched instead.
	// Without Web Locks nothing orders two tabs' commits, so a stored state is never taken over this
	// tab's own; a newer generation in storage makes it read `/state` again (§3.7 rule 6).
	if (
		core.localAhead ||
		core.outbox.layout === 'tab' ||
		(stored.stateGen ?? 0) <= core.stateGen
	) {
		return;
	}
	core.deviceState =
		stored.server === null ? null : ofScope(stored.server, 'device');
	core.stateGen = stored.stateGen ?? 0;
	refreshServer(core);
	if (stored.server !== null) {
		core.stateConfirmed = true;
		core.awaiting.delete('device');
	}
};

/**
 * The stream generation storage holds: the outbox's, or the record's (of
 * this clear) if a write fell behind. A page without IndexedDB holds its
 * outbox in memory, so it reads the stored documents' too.
 */
export const currentGen = (
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null
): number =>
	Math.max(
		tx.gen(ownStream(core)),
		storedGen(core, stored),
		core.outbox.storedGen(ownStream(core))
	);

/** The stream generation storage held when this tab last read it. */
export const sharedGen = (core: Core): number =>
	Math.max(
		core.outbox.gen(ownStream(core)),
		storedGen(core, readRecord(core)),
		core.outbox.storedGen(ownStream(core))
	);

/** The generation a new state commit takes: above storage's and above this tab's own. */
export const nextGen = (core: Core, current: number): number =>
	Math.max(current, core.stateGen, core.personGen) + 1;

/** This tab holds a state storage does not, newer than the one storage held at its generation then. */
export const goAhead = function goAhead(core: Core, base: string | null): void {
	core.localAhead = true;
	core.aheadOf = base;
};

/**
 * After this tab committed a state for every tab: other tabs see it once
 * this transaction's outbox write (which holds its generation) is stored.
 * Until then no stored state is taken over it; if that write fails, it
 * stays this tab's alone and answers to earlier requests are not newer.
 * The state was asked for while storage held generation `current`, at
 * revision `base` (`storedRevisionAt`).
 */
export const shareCommit = function shareCommit(
	core: Core,
	tx: OutboxTx,
	current: number,
	base: string | null
): void {
	if (core.store === null) {
		return;
	}
	core.localAhead = true;
	if (movesPerson(core, tx)) {
		const stream = ownStream(core);
		tx.setPersonGen(stream, Math.max(tx.gen(stream), tx.personGen(stream)));
	}
	unstoreAnswered(core, tx);
	const mine = core.localGen;
	const { stateGen, personGen } = core;
	tx.afterCommit(() => {
		if (core.localGen === mine) {
			core.localAhead = false;
			core.personAhead = false;
			core.aheadOf = null;
		}
	});
	tx.afterAbort(() => {
		core.localGen += 1;
		// Not above what storage holds: another tab's next commit takes the next generation, and this tab must
		// see it is behind. Not below it either: the state is newer than what storage held then.
		const tookPerson = core.personGen !== personGen;
		core.stateGen = Math.max(stateGen, current);
		core.personGen = tookPerson
			? Math.max(
					personGen,
					Math.min(current, core.outbox.personGen(ownStream(core)))
				)
			: personGen;
		goAhead(core, base);
	});
};

/** The revision a stored record holds at generation `gen` of this session's stream, if it holds that one. */
export const storedRevisionAt = (
	core: Core,
	stored: StoredStateV4 | null,
	gen: number
): string | null =>
	ownRecord(core, stored) && storedGen(core, stored) === gen
		? stored.revision
		: null;

/**
 * The clear generation this session belongs to after storage as read now.
 * A record written after a clear this tab has not seen yet carries that
 * clear too. This tab's own clear, not yet stored, takes a generation above
 * one another tab stored meanwhile (§3.7 rule 6).
 */
const latestClear = function latestClear(
	core: Core,
	clearGen: number,
	found: StoredStateV4 | null
): number {
	const seen = Math.max(clearGen, found?.clearGen ?? 0);
	return core.outbox.clearPending && seen >= core.clearGen ? seen + 1 : seen;
};

/**
 * Forgets what the session holds for the visitor after a clear, this tab's
 * or another's (§3.7 rule 7): answers to anything sent before it are
 * dropped. Storage is the clearing tab's to remove.
 */
export const resetSession = function resetSession(
	core: Core,
	clearGen: number
): void {
	core.resets += 1;
	core.v3Pending = false;
	core.v3Void = true;
	core.clearGen = clearGen;
	core.stateSeq += 1;
	core.localGen += 1;
	core.localAhead = false;
	core.personAhead = false;
	core.aheadOf = null;
	core.rotatedFrom = null;
	if (
		core.options.subjectId === undefined &&
		!core.outbox.detached &&
		(!core.minted ||
			core.server !== null ||
			core.deviceState !== null ||
			core.stateGen > 0 ||
			actsOf(core).length > 0)
	) {
		core.subjectId = core.uuid();
		core.minted = true;
	}
	core.bodies.clear();
	core.server = null;
	core.deviceState = null;
	core.personState = null;
	// The state starts again where the clear left the stream; later commits are newer than it.
	core.stateGen = (core.tx ?? core.outbox).clearedGen(ownStream(core));
	core.personGen = core.stateGen;
	core.retained.clear();
	core.unconfirmed.clear();
	core.unrecorded.clear();
	core.superseded.clear();
	core.answered.clear();
	core.receiptKeys.clear();
	core.stateConfirmed = true;
	core.awaiting.clear();
	core.keptInit = null;
	core.record = emptyRecordV4();
	core.deliveredNotices = {};
	core.routes.clear();
	core.draft.clear();
	core.lifts.clear();
	core.receipts.clear();
	core.actReceipts.clear();
	core.resulting.clear();
	core.sentBodies.clear();
	core.requested.clear();
	core.importRestrictions = [];
	core.legacyDecisions = {};
	core.localEffective.clear();
	core.localReasons.clear();
	core.mirrorPending = [];
	// The person is asked again after a clear, on this page too.
	core.dismissed = null;
	core.firstDue.clear();
	core.experimentExcludedPolicyHash = null;
};

/**
 * Joins storage as read now (under the store lock inside a transaction):
 * a later clear resets the session; a record of an older clear generation
 * is ignored. The outbox is read before the record, and every writer stores
 * the record first, so a settled act never leaves the view before the state
 * that holds it arrives. Returns true when a clear reset the session.
 */
const syncRotatedSubject = function syncRotatedSubject(core: Core): void {
	if (core.outbox.detached) {
		return;
	}
	const outbox = core.tx ?? core.outbox;
	const replaced =
		outbox.replacement(core.subjectId) ??
		(core.rotatedFrom === null
			? undefined
			: outbox.replacement(core.rotatedFrom));
	if (replaced !== undefined && replaced !== core.subjectId) {
		const origin = core.rotatedFrom ?? core.subjectId;
		core.hooks.applyRotatedSubject(core, core.subjectId, replaced);
		core.rotatedFrom = origin;
	}
};

const adoptSubjectFromOutbox = function adoptSubjectFromOutbox(
	core: Core
): void {
	if (!core.minted) {
		return;
	}
	const acts = actsOf(core);
	if (acts.some((a) => a.subjectId === core.subjectId)) {
		return;
	}
	const sharedAct = acts.find(
		(a) =>
			(a.clearGen ?? 0) >= core.clearGen &&
			a.property === core.property &&
			(a.localOnly === true) === (core.transport === null) &&
			a.subjectId !== core.subjectId
	);
	if (sharedAct !== undefined) {
		core.subjectId = sharedAct.subjectId;
		core.minted = false;
	}
};

export const syncStored = function syncStored(
	core: Core,
	clearGen: number,
	stored: StoredStateV4 | null
): boolean {
	// A page that gave IndexedDB up takes only the other tabs' clears: their records hold what its clear dropped.
	const found = core.outbox.detached ? null : stored;
	const latest = latestClear(core, clearGen, found);
	const reset = latest > core.clearGen;
	if (reset) {
		if (core.tx === null) {
			core.outbox.reload();
		}
		resetSession(core, latest);
	}
	syncRotatedSubject(core);
	if (found !== null && (found.clearGen ?? 0) < clearGen && core.tx !== null) {
		removeStale(core, found);
		return reset;
	}
	if (
		found === null ||
		(found.clearGen ?? 0) < core.clearGen ||
		!recordOfProperty(core, found)
	) {
		adoptSubjectFromOutbox(core);
		return reset;
	}
	const storedSubject = found.subject?.subjectId;
	if (storedSubject !== core.subjectId) {
		const ownActs = actsOf(core).some((a) => a.subjectId === core.subjectId);
		if (core.minted && storedSubject !== undefined && !ownActs) {
			core.subjectId = storedSubject;
			core.minted = false;
			if (core.outbox.layout === 'tab') {
				adoptShared(core, found);
			} else {
				adoptRecord(core, found);
				core.stateConfirmed = true;
				core.awaiting.delete('device');
			}
		}
		return reset;
	}
	adoptShared(core, found);
	return reset;
};

/**
 * Joins what other tabs stored (§3.7 rule 6) before the mirror is computed:
 * a clear another tab ran, and a newer server state for this subject and
 * property (so a settled act's overlay never gives way to an older state).
 * A subject this tab minted, with no acts of its own, yields to the subject
 * another tab stored. Returns true when another tab's clear reset the session.
 */
export const syncFromOtherTabs = function syncFromOtherTabs(
	core: Core
): boolean {
	// Until this tab's clear has its generation, nothing stored is known to be from after it.
	if (core.store === null || core.epochPending) {
		return false;
	}
	return syncStored(
		core,
		core.tx?.clearGen ?? core.outbox.clearGen(),
		readRecord(core)
	);
};

/** A record from before the last clear: that clear's cleanup did not finish, so this page finishes it. */
export const finishClear = async function finishClear(
	core: Core
): Promise<void> {
	try {
		await transact(core, (tx) => {
			syncStored(core, tx.clearGen, readRecord(core));
		});
	} catch (error) {
		diagnostic(core, 'record-write-failed', error);
	}
};

/** Another tab's outbox or record writes join this tab's mirror (§3.7 rule 6). */
const listenForOtherTabs = function listenForOtherTabs(
	core: Core,
	outboxKey: string
): void {
	const target =
		core.options.storageEvents === undefined
			? (globalThis as Partial<StorageEventTarget>)
			: core.options.storageEvents;
	if (
		core.store === null ||
		target === null ||
		typeof target.addEventListener !== 'function'
	) {
		return;
	}
	const onStorage: StorageEventListener = (event) => {
		if (
			event.key === outboxKey ||
			event.key?.startsWith(`${outboxKey}:`) === true ||
			event.key === core.recordKey ||
			event.key === null
		) {
			// Read only: this tab writes nothing from what another tab wrote.
			core.outbox.reload();
			core.hooks.recompute(core, { persist: false });
		}
	};
	// Without Web Locks each tab's own outbox document is its own to remove (§3.7 rule 6).
	const onPageHide = () => core.outbox.retire();
	target.addEventListener('storage', onStorage);
	target.addEventListener('pagehide', onPageHide);
	const onOnline = () => core.hooks.autoFlush(core);
	target.addEventListener('online', onOnline);
	core.unlisten = () => {
		target.removeEventListener?.('storage', onStorage);
		target.removeEventListener?.('pagehide', onPageHide);
		target.removeEventListener?.('online', onOnline);
	};
};

export const initSessionStorage = function initSessionStorage(
	core: Core,
	outboxKey: string
): void {
	if (restoreRecord(core)) {
		core.v3Void = true;
		void finishClear(core);
	}
	listenForOtherTabs(core, outboxKey);
};

/** The commit `persistAfter` stores, on a page without IndexedDB. */
export const aloneCommit = (
	core: Core,
	gen: number,
	before: { stateGen: number; personGen: number },
	person = false
): AloneCommit | undefined =>
	core.outbox.detached ? { gen, person, ...before } : undefined;

/**
 * Drops, in the next transaction, the acts the stored record now holds,
 * against that record as read then: without Web Locks another tab may have
 * replaced it since (§3.7 rule 8).
 */
const pruneSoon = async function pruneSoon(core: Core): Promise<void> {
	try {
		await transact(core, (tx) => {
			const stored = readRecord(core);
			if (!syncStored(core, tx.clearGen, stored)) {
				prune(core, tx, storedWrite(core, stored));
			}
		});
	} catch (error) {
		diagnostic(core, 'record-write-failed', error);
	}
};

/**
 * Writes the record once this transaction's outbox write is stored, under
 * the same lock: a record never holds a generation the outbox lacks, so a
 * reader always sees a record that fell behind. Acts whose receipts it
 * made durable then leave in the next transaction (§3.7 rule 8). Returns
 * what the stored record holds now, for this transaction's own prune.
 */
export const persistAfter = function persistAfter(
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null,
	alone?: AloneCommit
): RecordWrite {
	tx.afterCommit(() => {
		const marked =
			alone === undefined ||
			core.outbox.markGen(ownStream(core), alone.gen, alone.person);
		if (!marked) {
			// Not stored: another tab's next commit may take this generation, and this tab must not take it for its own.
			core.localGen += 1;
			core.stateGen = alone.stateGen;
			core.personGen = alone.personGen;
		}
		const written = marked
			? writeRecordTx(core, tx, readRecord(core))
			: storedWrite(core, readRecord(core));
		if (
			tx
				.acts()
				.some(
					(a) =>
						a.status === 'acknowledged' &&
						(a.ackGen ?? 0) <= written.gen &&
						belongs(core, a)
				)
		) {
			void pruneSoon(core);
		}
	});
	return storedWrite(core, stored);
};

const writeRecordSoon = async function writeRecordSoon(
	core: Core
): Promise<void> {
	try {
		await transact(core, (tx) => {
			core.recordDirty = false;
			const stored = readRecord(core);
			if (syncStored(core, tx.clearGen, stored)) {
				core.hooks.recompute(core, { persist: false });
				return;
			}
			core.hooks.recompute(core, { persist: false });
			prune(core, tx, persistAfter(core, tx, stored));
		});
		// The visitor's first stored choice: the next page may start from this answer (D7).
		core.hooks.keepInit(core);
	} catch (error) {
		// The transaction may have failed before it ran: the next change asks for the write again.
		core.recordDirty = false;
		diagnostic(core, 'record-write-failed', error);
	}
};

/**
 * Asks for a record write. It runs in a transaction, after this session
 * joined what storage holds, so it never writes a value computed from a
 * stale read.
 */
export const persistRecord = function persistRecord(core: Core): void {
	if (core.view?.policy === undefined || core.recordDirty || isDisposed(core)) {
		return;
	}
	core.recordDirty = true;
	void writeRecordSoon(core);
};
