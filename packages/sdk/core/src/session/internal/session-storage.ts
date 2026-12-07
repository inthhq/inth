import type { Envelope } from '@inth/policies/envelope';
import { compareInstants, earliestDeadline } from '@inth/policies/period';
import { restrictionsOf } from '@inth/policies/state';
import type { OperationKey, Purpose } from '@inth/policies/types';
import { syntheticKey } from '@inth/policies/vocabulary';
import type { V3CommandBatch, V3State } from '@inth/sdk-schema/v3';

import { STORAGE_KEY_V2 } from '../../libs/storage-keys';
import type { ClientPolicy } from '../client-policy.model';
import type { SessionClock } from '../clock';
import { dropKeptInit, encodeKeptInit } from '../kept-init';
import {
	encodeStoredConsentEnvelopeCompact,
	encodeStoredConsentEnvelopeJson,
} from '../legacy-read/envelope-encode.model';
import type { StoredConsentEnvelope } from '../legacy-read/record-codec.model';
import type { OutboxTx, QueuedAct } from '../outbox';
import { isMirrored, isOpen, jsonBytes, storeKeys } from '../outbox';
import type { StoredStateV4 } from '../record-v4.model';
import {
	decisionsFromState,
	decodeRecordV4,
	encodeRecordV4Cookie,
} from '../record-v4.model';
import { signalMemory } from '../signals/gpc';
import {
	actsOf,
	answeredAll,
	belongs,
	diagnostic,
	openActs,
	recordOfProperty,
	sdkName,
	sendAs,
} from './session-core-helpers';
import type { Core, RecordWrite } from './session-types';
import { TWO_STEP_WINDOW_MS, V3_CATEGORIES } from './session-types';

export const receiptPrefix = (core: Core): string =>
	`${core.recordKey}-receipt:`;

/** A subject's receipts, each under its own key; the prefix finds them without a record that lists them. */
export const subjectReceipts = (core: Core, subjectId: string): string =>
	`${receiptPrefix(core)}${encodeURIComponent(subjectId)}:`;

export const receiptKey = (core: Core, idempotencyKey: string): string =>
	`${subjectReceipts(core, core.subjectId)}${idempotencyKey}`;

/** Storage keys with a prefix; none when storage can't list its keys. */
export const keysWith = (core: Core, prefix: string): string[] =>
	core.store === null
		? []
		: storeKeys(core.store).filter((k) => k.startsWith(prefix));

/** Whether an act the outbox holds now, so one built since the last clear, has this idempotency key. */
export const liveAct = (core: Core, key: string): boolean =>
	actsOf(core).some((a) => a.command.idempotencyKey === key);

/**
 * Reads the receipts this session lacks: those a stored record lists, and
 * every one stored under this subject's prefix (without Web Locks a tab
 * whose view lagged may have rewritten the record without one, §3.7 rule 8).
 * `fenced`: a clear's cleanup never finished, so a prefix receipt counts
 * only for an act built since that clear.
 */
export const loadReceipts = function loadReceipts(
	core: Core,
	stored: StoredStateV4,
	fenced = false
): void {
	for (const [key, receipt] of Object.entries(stored.receipts ?? {})) {
		core.actReceipts.set(key, receipt);
	}
	const prefix = subjectReceipts(core, core.subjectId);
	const keys = new Set([
		...(stored.receiptKeys ?? []),
		...keysWith(core, prefix)
			.map((k) => k.slice(prefix.length))
			.filter((key) => !fenced || liveAct(core, key)),
	]);
	for (const key of keys) {
		if (core.receiptKeys.has(key)) {
			continue;
		}
		try {
			const receipt = core.store?.getItem(receiptKey(core, key));
			if (receipt) {
				core.actReceipts.set(key, receipt);
				core.receiptKeys.add(key);
			}
		} catch {
			// Unreadable now: read again with the next record.
		}
	}
};

/** The record as the session shows it: the stored one with every receipt, minus storage-only `keptInit`. */
export const withReceipts = (
	core: Core,
	record: StoredStateV4
): StoredStateV4 => {
	const { keptInit: _keptInit, ...publicRecord } = record;
	return {
		...publicRecord,
		receipts: Object.fromEntries(core.actReceipts),
	};
};

/**
 * The v3 key the projection writes, or `null` when this session writes none
 * (§3.8). Opt-in (`writeV3Projection: true`) and never under `core.recordKey`
 * so the v3 copy never overwrites or removes the v4 record.
 */
export const v3KeyOf = (core: Core): string | null => {
	if (core.test || core.options.writeV3Projection !== true) {
		return null;
	}
	const key =
		core.options.v3StorageKey ||
		core.options.storageConfig?.storageKey ||
		STORAGE_KEY_V2;
	if (key === core.recordKey) {
		diagnostic(core, 'v3-projection-key-collides', { key });
		return null;
	}
	return key;
};

/** Removes a key (and its cookie); false when storage refused the removal. */
export const removeKey = function removeKey(
	core: Core,
	key: string,
	cookie: boolean
): boolean {
	let removed = true;
	try {
		core.store?.removeItem(key);
	} catch (error) {
		removed = false;
		diagnostic(core, 'storage-remove-failed', { error, key });
	}
	if (cookie) {
		try {
			core.cookie?.remove?.(key);
		} catch (error) {
			diagnostic(core, 'cookie-remove-failed', { error, key });
		}
	}
	return removed;
};

/**
 * Inside a transaction: a record from before the clear storage holds
 * means that clear's cleanup did not finish (its tab died, a removal
 * threw, or a tab that had not seen it wrote after it). Finishes it: the
 * record, the receipts it lists, its cookie and the v3 projection go. This
 * only ever moves storage forward to that clear (§3.7 rule 7).
 */
export const removeStale = function removeStale(
	core: Core,
	stale: StoredStateV4
): void {
	const v3Key = v3KeyOf(core);
	if (v3Key !== null) {
		removeKey(core, v3Key, true);
	}
	let receiptsGone = true;
	const subject = stale.subject?.subjectId;
	if (subject !== undefined) {
		const prefix = subjectReceipts(core, subject);
		// A receipt whose own write landed before its record write failed is listed nowhere.
		const unlisted = keysWith(core, prefix)
			.map((k) => k.slice(prefix.length))
			.filter((key) => !liveAct(core, key));
		for (const key of new Set([...(stale.receiptKeys ?? []), ...unlisted])) {
			receiptsGone = removeKey(core, `${prefix}${key}`, false) && receiptsGone;
		}
	}
	if (receiptsGone) {
		removeKey(core, core.recordKey, true);
		return;
	}
	// The stored record fences what is left until a later load removes it; its cookie goes now.
	try {
		core.cookie?.remove?.(core.recordKey);
	} catch (error) {
		diagnostic(core, 'cookie-remove-failed', { error, key: core.recordKey });
	}
};

export const readRecord = function readRecord(
	core: Core
): StoredStateV4 | null {
	try {
		const raw = core.store?.getItem(core.recordKey) ?? null;
		if (core.recordRead?.raw !== raw) {
			core.recordRead = { raw, record: decodeRecordV4(raw) };
		}
		return core.recordRead.record;
	} catch {
		return null;
	}
};

const bodyKey = (core: Core, hash: string): string =>
	`${core.bodiesKey}${hash}`;

/** An envelope body: this page's, else the one the tab that built the act stored. */
export const bodyOf = function bodyOf(
	core: Core,
	hash: string
): Envelope | undefined {
	const known = core.bodies.get(hash);
	if (known !== undefined) {
		return known;
	}
	try {
		const raw = core.store?.getItem(bodyKey(core, hash));
		if (raw) {
			const body = JSON.parse(raw) as Envelope;
			core.bodies.set(hash, body);
			return body;
		}
	} catch {
		// Unreadable: the act goes without a body and is retried once with one.
	}
	return undefined;
};

export const needsBody = (core: Core, hash: string): boolean =>
	!core.sentBodies.has(hash) && bodyOf(core, hash) !== undefined;

/**
 * The batch wrapper (§3.6): fields every command in it was built with.
 * The identity token joins from memory (§3.7 rule 3), only for acts of this
 * session's account or of none.
 */
export const batchRequest = function batchRequest(
	core: Core,
	batch: readonly QueuedAct[],
	first: QueuedAct
): { request: V3CommandBatch; bodyHash: string | undefined } {
	const bodyHash = batch
		.map((a) => a.envelopeHash)
		.find((h): h is string => h !== null && needsBody(core, h));
	const request: V3CommandBatch = {
		commands: batch.map((a) => a.command),
		observedSignals: [...first.observedSignals],
		property: first.property,
		sdk: sdkName(core),
		shown: {
			age: first.shown.age,
			artifact: first.shown.artifact,
			language: first.shown.language,
			pending: [...first.observed.pending],
			policy: first.shown.policy,
			revisions: {
				device: first.observed.revisions.device,
				'known-person': first.observed.revisions['known-person'],
			},
			territory: first.shown.territory,
		},
		subjectId: first.subjectId,
	};
	if (core.identityToken && sendAs(core, first) !== null) {
		request.identityToken = core.identityToken;
	}
	if (first.experiment !== undefined) {
		request.experiment = {
			arm: first.experiment.arm,
			id: first.experiment.id,
		};
	}
	if (bodyHash !== undefined) {
		request.envelopeBody = bodyOf(core, bodyHash);
	}
	return { bodyHash, request };
};

export const requestBytes = (core: Core, batch: readonly QueuedAct[]): number =>
	batch[0] === undefined
		? 0
		: jsonBytes(batchRequest(core, batch, batch[0]).request);

/** Stores each body under its own key, so no tab's write replaces another's. */
export const persistBodies = function persistBodies(
	core: Core,
	hashes: Iterable<string | null>
): void {
	if (core.outbox.detached) {
		// Its acts are in memory, and their bodies with them.
		return;
	}
	for (const hash of new Set(hashes)) {
		const body = hash === null ? undefined : core.bodies.get(hash);
		if (hash === null || body === undefined) {
			continue;
		}
		try {
			// A hash names its body: one already stored is not written again.
			if (core.store?.getItem(bodyKey(core, hash)) === null) {
				core.store?.setItem(bodyKey(core, hash), JSON.stringify(body));
			}
		} catch {
			// Blocked storage: the body stays in memory for this page.
		}
	}
};

const releaseNow = function releaseNow(
	core: Core,
	hashes: Iterable<string | null>
): void {
	const referenced = new Set(
		[...actsOf(core).filter(isOpen), ...(core.tx?.appending() ?? [])].map(
			(a) => a.envelopeHash
		)
	);
	for (const hash of new Set(hashes)) {
		if (hash === null || referenced.has(hash)) {
			continue;
		}
		core.bodies.delete(hash);
		if (core.outbox.detached) {
			// It sees only its own acts: another tab's open act may still reference the stored body.
			continue;
		}
		try {
			core.store?.removeItem(bodyKey(core, hash));
		} catch {
			// Blocked storage has nothing to remove.
		}
	}
};

/**
 * Drops the bodies of these hashes once no open act, nor one whose append is
 * still ahead, references them. Inside a transaction it waits for the write:
 * a settlement that is not stored leaves its acts open, bodies included.
 */
export const releaseBodies = function releaseBodies(
	core: Core,
	hashes: Iterable<string | null>
): void {
	const { tx } = core;
	if (tx !== null) {
		const pending = [...hashes];
		tx.afterCommit(() => releaseNow(core, pending));
		return;
	}
	releaseNow(core, hashes);
};

export const receiptsIn = (record: StoredStateV4): Set<string> =>
	new Set([
		...(record.receiptKeys ?? []),
		...Object.keys(record.receipts ?? {}),
	]);

/** Whether a stored record is this session's: its subject, property and clear generation. */
export const ownRecord = (
	core: Core,
	stored: StoredStateV4 | null
): stored is StoredStateV4 =>
	stored !== null &&
	stored.subject?.subjectId === core.subjectId &&
	recordOfProperty(core, stored) &&
	(stored.clearGen ?? 0) >= core.clearGen;

/** The stored record's state generation for this session's stream. */
export const storedGen = (core: Core, stored: StoredStateV4 | null): number =>
	ownRecord(core, stored) ? (stored.stateGen ?? 0) : 0;

/** Key identifying which backend and property an inline `keptInit` entry belongs to. */
export const keptInitKeyOf = (core: Core): string =>
	`${core.options.backendURL ?? ''}|${core.property ?? ''}`;

/** Drops `keptInit` from memory, any legacy standalone key, and the stored record. */
export const dropStoredKeptInit = function dropStoredKeptInit(
	core: Core
): void {
	core.keptInit = null;
	delete core.record.keptInit;
	dropKeptInit(core.store);
	const stored = readRecord(core);
	if (stored?.keptInit === undefined || core.store === null) {
		return;
	}
	const { keptInit: _omitted, ...withoutKept } = stored;
	try {
		core.store.setItem(core.recordKey, JSON.stringify(withoutKept));
		core.recordRead = null;
	} catch {
		// Blocked storage: nothing to update.
	}
};

/** What the stored record holds for this session; without storage, its own state is all there is. */
export const storedWrite = (
	core: Core,
	stored: StoredStateV4 | null
): RecordWrite =>
	core.store === null
		? { gen: core.stateGen, receipts: null }
		: {
				gen: storedGen(core, stored),
				receipts: ownRecord(core, stored) ? receiptsIn(stored) : new Set(),
			};

/**
 * Whether another tab stored a different state under this session's own
 * generation (without Web Locks two commits can take one number): which
 * is newer is unknown, so this tab writes neither over the other and
 * reads `/state` again. The state this tab's own unstored commit replaced
 * is no such state.
 */
export const collides = (core: Core, stored: StoredStateV4 | null): boolean =>
	core.stateGen > 0 &&
	storedGen(core, stored) === core.stateGen &&
	stored !== null &&
	stored.revision !== (core.server?.revision ?? 'root') &&
	!(core.localAhead && stored.revision === core.aheadOf);

/**
 * Writes each receipt not yet stored under its own key, those of acts
 * another tab settled included (so those acts may leave the outbox).
 * Returns the receipts that must go inline in the record: those whose own
 * key could not be written, and those the stored record already holds so.
 */
const storeReceipts = function storeReceipts(
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null
): Map<string, string> {
	for (const act of tx.acts()) {
		const key = act.command.idempotencyKey;
		if (
			act.status === 'acknowledged' &&
			act.receipt &&
			belongs(core, act) &&
			!core.actReceipts.has(key)
		) {
			core.actReceipts.set(key, act.receipt);
		}
	}
	const inline = new Map<string, string>();
	if (ownRecord(core, stored)) {
		for (const [key, receipt] of Object.entries(stored.receipts ?? {})) {
			if (!core.receiptKeys.has(key)) {
				inline.set(key, receipt);
			}
		}
	}
	for (const [key, receipt] of core.actReceipts) {
		if (core.receiptKeys.has(key)) {
			continue;
		}
		try {
			core.store?.setItem(receiptKey(core, key), receipt);
			core.receiptKeys.add(key);
			inline.delete(key);
		} catch {
			inline.set(key, receipt);
			diagnostic(core, 'receipt-write-failed', key);
		}
	}
	return inline;
};

/** Whether `core.server` holds temporary restriction rows overlaid from a shared record cookie. */
const hasCookieOverlay = (core: Core): boolean =>
	core.server !== null &&
	(core.server.rights.some((r) => r.requestId === 'cookie') ||
		core.server.objections.some((o) => o.requestId === 'cookie') ||
		core.server.signals.some((s) => s.requestId === 'cookie'));

/** Whether the shared record cookie must be left untouched until `/state` answers. */
const keepSharedRecordCookie = (core: Core): boolean =>
	core.cookieDomain !== '' &&
	openActs(core).length === 0 &&
	(!core.stateConfirmed || core.awaiting.size > 0 || hasCookieOverlay(core));

/** Whether a detached outbox session has no confirmed state yet. */
const detachedWithoutState = (core: Core): boolean =>
	core.outbox.detached &&
	core.deviceState === null &&
	core.personState === null;

/** `core.events` for the restrictions the mirror holds; the rest are pruned. */
const restrictionEvents = function restrictionEvents(
	core: Core
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const { id } of restrictionsOf(core.mirror)) {
		const request = core.events.get(id);
		if (request !== undefined) {
			out[id] = request;
		}
	}
	return out;
};

/** Takes the eventId of each stored restriction's request as this tab's own. */
export const adoptEvents = function adoptEvents(
	core: Core,
	stored: StoredStateV4
): void {
	for (const [eventId, requestId] of Object.entries(stored.events ?? {})) {
		core.events.set(eventId, requestId);
	}
};

/** Step-1 lifts still inside their window, for a step 2 after a reload (§10.12). */
const liftMemory = function liftMemory(
	core: Core
): NonNullable<StoredStateV4['lifts']> {
	const now = core.clock.nowMs();
	// Only step 1s still pending: a completed one never comes back from the record, a cancelled one is listed as such.
	const pending = new Set(
		core.mirror.pendingOptBackIns.map((p) => p.requestId)
	);
	const lifts: NonNullable<StoredStateV4['lifts']> = Object.fromEntries(
		[...core.lifts].filter(
			([, m]) => now - m.at <= TWO_STEP_WINDOW_MS && pending.has(m.requestId)
		)
	);
	for (const [requestId, at] of core.cancelledOptBackIns) {
		if (now - at <= TWO_STEP_WINDOW_MS) {
			lifts[requestId] = { at, cancelled: true, requestId };
		}
	}
	return lifts;
};

const isQuotaError = (error: unknown): boolean =>
	error instanceof Error &&
	(error.name === 'QuotaExceededError' ||
		error.name === 'NS_ERROR_DOM_QUOTA_REACHED');

const storeRecordJson = (core: Core, record: StoredStateV4): boolean => {
	if (core.store === null) {
		return false;
	}
	try {
		core.store.setItem(core.recordKey, JSON.stringify(record));
		return true;
	} catch (error) {
		if (record.keptInit !== undefined && isQuotaError(error)) {
			delete record.keptInit;
			try {
				core.store.setItem(core.recordKey, JSON.stringify(record));
				return true;
			} catch {
				// Fall through to diagnostic below.
			}
		}
		diagnostic(core, 'record-write-failed');
		return false;
	}
};

const buildRecord = function buildRecord(
	core: Core,
	policy: ClientPolicy,
	receiptKeys: string[]
): StoredStateV4 {
	const pending = new Set(openActs(core).map((a) => a.command.requestId));
	// Legacy v3 grants stay in the record until the server confirms or drops them.
	const decisions = core.stateConfirmed ? {} : { ...core.legacyDecisions };
	Object.assign(
		decisions,
		decisionsFromState(core.mirror, policy, pending, core.record.decisions)
	);
	for (const entry of Object.values(decisions)) {
		const receipt = core.receipts.get(entry.requestId);
		if (receipt !== undefined) {
			entry.receipt = receipt;
		}
	}
	const record: StoredStateV4 = {
		clearGen: core.clearGen,
		context: core.view
			? {
					ageBounds: core.view.ageBounds,
					artifact: core.view.hashes.artifact,
					config: core.view.hashes.config,
					issuedAt: core.view.resolution.at,
					policy: core.view.hashes.policy,
					release: core.view.hashes.release,
				}
			: core.record.context,
		decisions,
		deliveries: Object.fromEntries(
			Object.entries(core.deliveredNotices).map(([notice, at]) => [
				notice,
				{ at, version: notice },
			])
		),
		events: restrictionEvents(core),
		hashes: {
			envelope:
				core.envelopes.get('device')?.hash ?? core.record.hashes.envelope,
			templateSet: core.view?.hashes.templateSet ?? null,
		},
		imported: core.importRestrictions,
		lifts: liftMemory(core),
		property: core.property,
		receiptKeys,
		revision: core.server?.revision ?? 'root',
		server: core.deviceState,
		signals: signalMemory(core.mirror, core.record.signals),
		stateGen: core.stateGen,
		subject: { subjectId: core.subjectId },
		v: 4,
	};
	if (!core.test && Object.keys(decisions).length > 0) {
		if (core.keptInit === null && core.lastInit !== null) {
			core.keptInit = encodeKeptInit(
				keptInitKeyOf(core),
				core.lastInit.view,
				core.lastInit.offsetMs,
				core.clock.wallMs()
			);
			core.lastInitKept = true;
			dropKeptInit(core.store);
		}
		if (core.keptInit !== null) {
			record.keptInit = core.keptInit;
		}
	}
	return record;
};

/**
 * The record as SSR may read it: SSR sees no act instants, so a grant past
 * every `consentMax` deadline or before `invalidateGrantsBefore` leaves the
 * cookie (unanswered, closed) rather than reading as granted.
 */
const cookieView = function cookieView(
	record: StoredStateV4,
	policy: ClientPolicy,
	at: string
): StoredStateV4 {
	const { settings } = policy;
	const counts = (key: string, d: StoredStateV4['decisions'][string]) => {
		if (!d.value) {
			return true;
		}
		const deadline = earliestDeadline(d.at, settings.consentMax ?? []);
		if (deadline !== null && compareInstants(at, deadline) >= 0) {
			return false;
		}
		const before =
			settings.invalidateGrantsBefore?.[key.split('|')[1] as Purpose];
		return before === undefined || compareInstants(d.at, before) > 0;
	};
	return {
		...record,
		decisions: Object.fromEntries(
			Object.entries(record.decisions).filter(([key, d]) => counts(key, d))
		),
	};
};

/**
 * A click's instant on the session clock.
 *
 * `actionAt` is read from the page's clock at the tap. Acts are stamped on
 * the session clock, which is anchored to the server, and on a device whose
 * clock is wrong the two differ by that error. What carries over is how long
 * ago the click was, measured on the page's clock, where the error cancels.
 *
 * Before the first `/init` answer the session clock is still the device's,
 * for every act: this keeps a click on the same timeline as the rest, and
 * adds no device-time path of its own.
 */
export const clickInstant = function clickInstant(
	clock: SessionClock,
	actionAt: number
): string {
	return new Date(clock.nowMs() - (clock.wallMs() - actionAt)).toISOString();
};

/** The latest instant per purpose the record answers with a decision the server holds. */
const answeredPurposes = function answeredPurposes(
	record: StoredStateV4
): Map<string, number> {
	const latest = new Map<string, number>();
	for (const [key, d] of Object.entries(record.decisions)) {
		if (d.status === 'pending') {
			continue;
		}
		const purpose = key.split('|')[1] ?? '';
		const at = Date.parse(d.at);
		latest.set(purpose, Math.max(latest.get(purpose) ?? at, at));
	}
	return latest;
};

/**
 * The instant a projected category carries. A refusal reads back as
 * answered only by a refusal of the purpose or a purpose grant recorded
 * after it (`importAnswered`), and narrowed only by operation grants
 * recorded after it (`narrowImport`). So a category that is false while
 * the purpose itself, or one of its operations, is granted and open
 * carries an instant just before the earliest such grant: read back, those
 * grants stand and the closed operations' own refusals stay. Otherwise it
 * is the latest decision's.
 */
const projectionInstant = function projectionInstant(
	server: V3State | null,
	q: Purpose,
	value: boolean,
	latest: number,
	openOperations: ReadonlySet<string>
): number {
	if (value || server === null) {
		return latest;
	}
	const key = `purpose:${q}`;
	const last = (items: readonly { operation: string; at: string }[]) =>
		items
			.filter((d) => d.operation === key)
			.reduce((max, d) => Math.max(max, Date.parse(d.at)), -1);
	const grants = server.grants.filter((g) => g.activity === undefined);
	const granted = last(grants);
	const refused = last(server.refusals.filter((r) => r.activity === undefined));
	const standing = [
		...(granted > refused && granted >= 0 ? [granted] : []),
		...grants
			.filter((g) => openOperations.has(g.operation))
			.map((g) => Date.parse(g.at)),
	];
	return standing.length === 0
		? latest
		: Math.min(latest, Math.min(...standing) - 1);
};

/** Whether a shared-domain session should write a subject-only v3 projection cookie. */
const shouldShareSubjectProjection = (core: Core): boolean =>
	core.cookieDomain !== '' &&
	!hasCookieOverlay(core) &&
	(core.mirror.rights.length > 0 ||
		core.mirror.objections.length > 0 ||
		core.mirror.signals.length > 0 ||
		Object.keys(core.deliveredNotices).length > 0 ||
		(core.server?.notices.length ?? 0) > 0);

/**
 * The v3 projection (§3.8): a category is true only when `has(purpose)` is
 * open and every site operation of that purpose is open; otherwise false.
 * It is written only from confirmed server state (never while `/state` is
 * outstanding, so an unconfirmed view never replaces a v3 record), only for
 * purposes the visitor answered with a decision the server holds, and never
 * in a test session.
 */
const writeV3Projection = function writeV3Projection(
	core: Core,
	policy: ClientPolicy
): void {
	const answered = answeredPurposes(core.record);
	const v3Key = v3KeyOf(core);
	if (v3Key === null || !core.stateConfirmed || core.awaiting.size > 0) {
		return;
	}
	if (answered.size === 0 && !shouldShareSubjectProjection(core)) {
		if (
			core.importRestrictions.length === 0 &&
			Object.keys(core.legacyDecisions).length === 0 &&
			openActs(core).length === 0
		) {
			let hasStored = false;
			try {
				const existing = core.store?.getItem(v3Key);
				hasStored = existing !== null && existing !== undefined;
			} catch {
				hasStored = false;
			}
			if (hasStored) {
				removeKey(core, v3Key, true);
			}
		}
		return;
	}
	const open = (key: OperationKey) => core.gates.get(key)?.open === true;
	const categories: StoredConsentEnvelope['categories'] = {};
	for (const q of V3_CATEGORIES) {
		const at = answered.get(q);
		if (at === undefined) {
			continue;
		}
		const operations = policy.operations.filter(
			(o) => !o.synthetic && o.purposes.includes(q)
		);
		const value = open(syntheticKey(q)) && operations.every((o) => open(o.key));
		categories[q] = {
			basis: { kind: 'legacy-v2' },
			confirmedAt: projectionInstant(
				core.server,
				q,
				value,
				at,
				new Set(operations.filter((o) => open(o.key)).map((o) => o.key))
			),
			value,
		};
	}
	const envelope: StoredConsentEnvelope = {
		categories,
		subject: { subjectId: core.subjectId },
		version: 3,
	};
	try {
		core.store?.setItem(v3Key, encodeStoredConsentEnvelopeJson(envelope));
		core.cookie?.write(v3Key, encodeStoredConsentEnvelopeCompact(envelope));
	} catch {
		diagnostic(core, 'v3-projection-write-failed');
	}
};

/**
 * Inside a transaction: writes receipts not yet stored (each under its own
 * key; one that doesn't fit goes inline in the record), then the record
 * that lists them, then the cookie and the v3 projection. A write that
 * fails leaves the stored record as it was; no record ever replaces a
 * stored receipt list with a shorter one. A state this tab holds that
 * storage doesn't is never written for other tabs (§3.7 rule 6).
 */
/** Whether `core.recordKey` holds an unmigrated non-v4 record that must stay intact while `/state` or `importV3OnStart` is still pending. */
const preservesUnmigratedLegacyRecord = (
	core: Core,
	stored: StoredStateV4 | null
): boolean => {
	if (
		stored !== null ||
		(!core.v3Pending && core.stateConfirmed && core.awaiting.size === 0) ||
		openActs(core).length > 0
	) {
		return false;
	}
	try {
		const raw = core.store?.getItem(core.recordKey);
		return raw !== null && raw !== undefined && decodeRecordV4(raw) === null;
	} catch {
		return false;
	}
};

export const writeRecordTx = function writeRecordTx(
	core: Core,
	tx: OutboxTx,
	stored: StoredStateV4 | null
): RecordWrite {
	const kept = () => storedWrite(core, stored);
	const policy = core.view?.policy;
	if (core.store === null) {
		return kept();
	}
	// Not while this session's own clear is unstored, nor while its state is ahead of storage, nor over a
	// newer state or another of its generation (without Web Locks a tab may hold an older one). Without
	// IndexedDB the clear was never stored: the record holds what it dropped until the server answers.
	// Also keep an unmigrated v3 record under `recordKey` intact while initial `/state` is outstanding
	// and the visitor has made no new choice yet.
	if (
		policy === undefined ||
		core.clearGen !== tx.clearGen ||
		core.epochPending ||
		core.localAhead ||
		storedGen(core, stored) > core.stateGen ||
		collides(core, stored) ||
		detachedWithoutState(core) ||
		preservesUnmigratedLegacyRecord(core, stored)
	) {
		return kept();
	}
	const inline = storeReceipts(core, tx, stored);
	const receiptKeys = new Set([
		...(ownRecord(core, stored) ? (stored.receiptKeys ?? []) : []),
		...core.receiptKeys,
	]);
	const record = buildRecord(core, policy, [...receiptKeys].sort());
	if (inline.size > 0) {
		record.receipts = Object.fromEntries(inline);
	}
	if (!storeRecordJson(core, record)) {
		return kept();
	}
	core.minted = false;
	core.record = withReceipts(core, record);
	if (!keepSharedRecordCookie(core)) {
		try {
			core.cookie?.write(
				core.recordKey,
				encodeRecordV4Cookie(
					cookieView(record, policy, core.clock.now()),
					core.mirror
				)
			);
		} catch {
			diagnostic(core, 'cookie-write-failed');
		}
	}
	writeV3Projection(core, policy);
	return { gen: record.stateGen ?? 0, receipts: receiptsIn(record) };
};

/**
 * Drops acts settled for good from this session's stream: acknowledged
 * acts the stored state holds (its generation is at least theirs) once
 * their receipt is stored (§3.7 rule 8), refused expanding acts and
 * undelivered ones. Each leaves through the settlement watermark, so no
 * tab reads it back in.
 */
export const prune = function prune(
	core: Core,
	tx: OutboxTx,
	written: RecordWrite
): void {
	for (const act of tx.acts()) {
		if (!belongs(core, act)) {
			continue;
		}
		const key = act.command.idempotencyKey;
		// An act storage never held is settled against this session's own state, its receipt with it. One this
		// tab's pending key still lists is held there, and another tab may store it from there: it stays until
		// that key no longer lists it.
		const memory = tx.unsaved(key);
		const gen = memory ? Math.max(written.gen, core.stateGen) : written.gen;
		const held =
			act.status === 'acknowledged' &&
			(act.ackGen ?? 0) <= gen &&
			(memory
				? !tx.pendingListed(key)
				: !act.receipt ||
					written.receipts === null ||
					written.receipts.has(key));
		if (
			held ||
			(!isMirrored(act) && act.status !== 'acknowledged') ||
			answeredAll(core, act, false)
		) {
			tx.remove(key);
		}
	}
};
