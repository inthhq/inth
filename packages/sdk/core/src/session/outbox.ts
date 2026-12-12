/**
 * Outbox v2 (impl/sdk.md §3.7). Append-only: acts are never rewritten,
 * merged, narrowed or superseded. Batching groups consecutive acts built
 * with the same capture; it never changes one.
 *
 * Two layouts (rule 6). With Web Locks every tab shares one document under
 * `inth-outbox-v2` and changes it only inside a transaction: one
 * synchronous read-modify-write while this tab holds the store lock, so no
 * tab ever writes a value computed from a stale read. Each act gets the
 * next sequence number of its stream (subject and property) when it is
 * stored, and the stream is FIFO by that number. A stream keeps which
 * sequences are settled (a contiguous watermark plus exceptions above it),
 * so a settled act is never read back in, and a confirmed-state generation
 * that every settlement, state commit and clear bumps.
 *
 * Without Web Locks localStorage has no compare-and-set, so each tab writes
 * only its own document (`inth-outbox-v2:<tab>`), with a heartbeat, and
 * reads every tab's. An act keeps the tab that first stored it (its origin)
 * and that tab's sequence; whoever settles it records the sequence under
 * that origin, and no copy of a settled act is read again. Each tab's acts
 * stay in their order; across tabs the order is by creation time, best
 * effort. With a clear-generation authority (IndexedDB) a sender adopts the
 * acts of a tab whose heartbeat is stale by copying them into its own
 * document; two tabs sending one act is harmless (the server dedupes by
 * idempotency key). Without one a tab sends only the acts it built.
 *
 * A tab reads storage between transactions only to refresh its view; it
 * writes nothing from that read. An act whose write failed stays in memory
 * with the tab that built it (`unsaved`): only that tab sends it, and each
 * transaction tries to store it. Every act keeps the clear generation it
 * was built under and is dropped once a newer one is seen (rule 7).
 */

import { utf8Encode } from '@inth/policies/digest';
import { classifyAction } from '@inth/policies/state';
import type { Observed } from '@inth/policies/state';
import type {
	V3CommandBatchExperiment,
	V3Shown,
	V3WireCommand,
} from '@inth/sdk-schema/v3';
import {
	isValidV3CommandAdapters,
	V3_BATCH_MAX_BYTES,
	V3_BATCH_MAX_COMMANDS,
	V3_EXPERIMENT_MAX_CHARS,
} from '@inth/sdk-schema/v3-wire';

import { OUTBOX_V2_KEY, TEST_OUTBOX_V2_KEY } from '../libs/storage-keys';
import { isValidObserved } from './record-v4.model';
import type { TabLock } from './sender-lock';

export { OUTBOX_V2_KEY, TEST_OUTBOX_V2_KEY };

export type QueuedActStatus =
	| 'queued'
	| 'sent'
	| 'acknowledged'
	| 'rejected'
	| 'undelivered';

/** Policy and presentation coordinates of the view an act was built from. */
export type QueuedActView = Omit<V3Shown, 'pending' | 'revisions'>;

export interface QueuedAct {
	v: 2;
	command: V3WireCommand;
	/** `command:` digest, computed once when the act is built (§3.6 rule 1). */
	digest: string;
	/**
	 * Server-confirmed revisions per scope and queued unconfirmed requestIds
	 * in the view the act was built from.
	 */
	observed: Observed;
	/** What the visitor was shown (policy, artifact, territory, age, language). */
	shown: QueuedActView;
	/** Experiment arm active when this act was built, carried on the batch wrapper. */
	experiment?: V3CommandBatchExperiment;
	observedSignals: readonly 'gpc'[];
	envelopeHash: string | null;
	/**
	 * Qualified id (`${packId}:${rowId}`) of the notice an `acknowledge`
	 * names; its version is the command's `notice` (§10.12).
	 */
	noticeId?: string | null;
	/** Built in a backend-free mode (§3.10): applied locally, never sent. */
	localOnly?: true;
	subjectId: string;
	property: string | null;
	/**
	 * The account (a hash of the identity token) the session was identified
	 * as when it built the act; `null` when anonymous. A batch carries an
	 * identity token only for acts of that account or of none.
	 */
	account?: string | null;
	/** The clear generation the act was built under (§3.7 rule 7). */
	clearGen?: number;
	createdAt: number;
	attempts: number;
	nextAt: number;
	status: QueuedActStatus;
	/** Position in its stream (shared document) or in its origin tab's acts (per-tab documents). */
	seq?: number;
	/** Per-tab documents: the tab that first stored the act. */
	origin?: string;
	/** Server answer once acknowledged. */
	effective?: boolean;
	/** The event the server recorded it as. */
	eventId?: string;
	receipt?: string | null;
	resultingRevision?: string;
	/** The stream generation its acknowledgement made; a state of an older one does not hold it. */
	ackGen?: number;
	/** Refusal code for a rejected act. */
	code?: string;
	/**
	 * A rejected restrictive act: the restrictions later effective acts
	 * answered, stored with each answer's acknowledgement so they outlive
	 * its pruning (§3.6 rule 4).
	 */
	answered?: string[];
}

export interface KeyValueStore {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
	removeItem: (key: string) => void;
	/** Key enumeration as localStorage has it: tabs without Web Locks read each other's documents through it. */
	readonly length?: number;
	key?: (index: number) => string | null;
}

export const OUTBOX_MAX_ACTS = 500;
export const OUTBOX_MAX_BYTES = 512 * 1024;
const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 60 * 60 * 1000;
/** Expanding acts stop retrying after 30 days (rule 4). */
export const EXPANDING_RETRY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Per-tab documents: a tab whose heartbeat is older than this has its acts adopted. */
export const TAB_STALE_MS = 10_000;
/** How often a tab with stored acts renews its heartbeat. */
export const TAB_HEARTBEAT_MS = TAB_STALE_MS / 3;
/**
 * A pending key not rewritten for this long belongs to a tab that is gone:
 * longer than a hidden tab's timers may be held back (browsers run them as
 * rarely as once a minute), as a live tab's acts are its own to store.
 */
export const PENDING_STALE_MS = 2 * 60 * 1000;

export const isRestrictive = (act: QueuedAct): boolean =>
	classifyAction(act.command.action) === 'restrictive';

export const isOpen = (act: QueuedAct): boolean =>
	act.status === 'queued' || act.status === 'sent';

/** Acts the mirror re-applies: open ones, and refused restrictive ones (§3.6 rule 4). */
export const isMirrored = (act: QueuedAct): boolean =>
	isOpen(act) || (act.status === 'rejected' && isRestrictive(act));

/** One subject on one property: the unit of FIFO order (§3.7 rule 2). */
export const streamOf = (subjectId: string, property: string | null): string =>
	JSON.stringify([subjectId, property]);

const streamOfAct = (act: QueuedAct): string =>
	streamOf(act.subjectId, act.property);

/** Settled sequences: every one at or below `settled`, and the exceptions above it. */
interface Watermark {
	settled: number;
	exceptions: number[];
}

export interface StreamLedger extends Watermark {
	/** The sequence number the next stored act gets. */
	next: number;
	/** Confirmed-state generation: bumped by every settlement, state commit and clear. */
	gen: number;
	/** The generation of the last known-person acknowledgement: a tab whose known-person state is older is behind. */
	personGen?: number;
	/** The generation the last clear left; a session reset by it starts there. */
	clearedGen?: number;
}

/** Per-tab documents: the sequences of one origin tab that are settled. */
interface OriginMarks extends Watermark {
	/** When this document last settled one of them. */
	at: number;
}

/** A replacement subject id claimed on 409 `subject_conflict`. */
export interface SubjectReplacement {
	to: string;
	at: number;
}

const OUTBOX_MAX_REPLACEMENTS = 64;

export interface OutboxDoc {
	v: 3;
	/** Bumped by every `clear()` (§3.7 rule 7). */
	clearGen: number;
	/** Stored acts in the order they were stored. */
	acts: QueuedAct[];
	streams: Record<string, StreamLedger>;
	/** Per-tab documents: the tab that writes this one, its heartbeat and its next sequence. */
	tab?: string;
	beat?: number;
	next?: number;
	/** Per-tab documents: settled sequences per origin tab. */
	origins?: Record<string, OriginMarks>;
	/**
	 * Shared document: acts stored from another tab's pending key, with when.
	 * That tab may be alive and hold them still: no tab takes them from a
	 * pending key or its memory again.
	 */
	fromPending?: Record<string, number>;
	/** Shared document: acts a tab stored that its pending key still lists, while it does. */
	listedStored?: string[];
	/**
	 * Subject replacements claimed on 409 `subject_conflict`, keyed by the
	 * dead subject id and cleared on `clear()`.
	 */
	replacements?: Record<string, SubjectReplacement>;
}

const emptyDoc = (): OutboxDoc => ({
	acts: [],
	clearGen: 0,
	streams: {},
	v: 3,
});

const num = (n: unknown): number => (typeof n === 'number' ? n : 0);

const seqsOf = (value: unknown): number[] =>
	Array.isArray(value)
		? value.filter((n): n is number => typeof n === 'number')
		: [];

const ledgerOf = (value: unknown): StreamLedger | null => {
	if (typeof value !== 'object' || value === null) {
		return null;
	}
	const l = value as Partial<StreamLedger>;
	return {
		clearedGen: num(l.clearedGen),
		exceptions: seqsOf(l.exceptions),
		gen: num(l.gen),
		next: Math.max(1, num(l.next)),
		personGen: num(l.personGen),
		settled: num(l.settled),
	};
};

const covers = (w: Watermark | undefined, seq: number): boolean =>
	w !== undefined && (seq <= w.settled || w.exceptions.includes(seq));

/** Adds settled sequences, keeping the watermark contiguous. */
const advance = function advance(w: Watermark, seqs: Iterable<number>): void {
	for (const seq of seqs) {
		if (!covers(w, seq)) {
			w.exceptions.push(seq);
		}
	}
	while (w.exceptions.includes(w.settled + 1)) {
		w.settled += 1;
	}
	w.exceptions = w.exceptions
		.filter((s) => s > w.settled)
		.sort((a, b) => a - b);
};

export const isSettled = (ledger: StreamLedger | undefined, seq: number) =>
	covers(ledger, seq);

const marksOf = (value: unknown): Record<string, OriginMarks> => {
	const out: Record<string, OriginMarks> = {};
	if (typeof value !== 'object' || value === null) {
		return out;
	}
	for (const [origin, m] of Object.entries(value)) {
		if (typeof m === 'object' && m !== null) {
			const marks = m as Partial<OriginMarks>;
			out[origin] = {
				at: num(marks.at),
				exceptions: seqsOf(marks.exceptions),
				settled: num(marks.settled),
			};
		}
	}
	return out;
};

const isValidShownView = (value: unknown): value is QueuedActView => {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const s = value as Partial<QueuedActView>;
	return (
		typeof s.artifact === 'string' &&
		typeof s.policy === 'string' &&
		(s.territory === null || typeof s.territory === 'string') &&
		typeof s.age === 'string' &&
		typeof s.language === 'string' &&
		s.language.length > 0
	);
};

const isValidExperimentRef = (
	value: unknown
): value is V3CommandBatchExperiment => {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const ref = value as Record<string, unknown>;
	return (
		typeof ref.id === 'string' &&
		ref.id.length > 0 &&
		ref.id.length <= V3_EXPERIMENT_MAX_CHARS &&
		typeof ref.arm === 'string' &&
		ref.arm.length > 0 &&
		ref.arm.length <= V3_EXPERIMENT_MAX_CHARS
	);
};

const isValidQueuedAct = (a: unknown): a is QueuedAct => {
	if (typeof a !== 'object' || a === null) {
		return false;
	}
	const act = a as Partial<QueuedAct>;
	if (
		act.v !== 2 ||
		typeof act.command?.idempotencyKey !== 'string' ||
		!isValidObserved(act.observed) ||
		!isValidShownView(act.shown) ||
		(act.experiment !== undefined && !isValidExperimentRef(act.experiment))
	) {
		return false;
	}
	return (
		act.command.adapters === undefined ||
		isValidV3CommandAdapters(act.command.adapters)
	);
};

const parseReplacements = (
	value: unknown
): Record<string, SubjectReplacement> | undefined => {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return undefined;
	}
	const out: Record<string, SubjectReplacement> = {};
	let count = 0;
	for (const [from, entry] of Object.entries(value)) {
		if (typeof entry !== 'object' || entry === null) {
			continue;
		}
		const { to, at } = entry as Partial<SubjectReplacement>;
		if (
			from.length > 0 &&
			typeof to === 'string' &&
			to.length > 0 &&
			to !== from &&
			typeof at === 'number' &&
			Number.isFinite(at)
		) {
			out[from] = { at, to };
			count += 1;
		}
	}
	return count > 0 ? out : undefined;
};

/** Deterministic tie-breaker across per-tab claims without Web Locks: earliest timestamp, then lexicographically smallest id. */
const betterReplacement = (
	candidate: SubjectReplacement,
	existing: SubjectReplacement
): boolean =>
	candidate.at < existing.at ||
	(candidate.at === existing.at && candidate.to < existing.to);

const mergeReplacements = (
	target: Record<string, SubjectReplacement>,
	source: Readonly<Record<string, SubjectReplacement>> | undefined
): void => {
	if (source === undefined) {
		return;
	}
	for (const [from, entry] of Object.entries(source)) {
		const current = target[from];
		if (current === undefined || betterReplacement(entry, current)) {
			target[from] = { ...entry };
		}
	}
};

const resolveReplacement = (
	replacements: Readonly<Record<string, SubjectReplacement>> | undefined,
	from: string
): string | undefined => {
	if (replacements === undefined) {
		return undefined;
	}
	let current = from;
	const seen = new Set<string>([from]);
	for (;;) {
		const next = replacements[current]?.to;
		if (next === undefined || seen.has(next)) {
			return current === from ? undefined : current;
		}
		seen.add(next);
		current = next;
	}
};

const keyOf = (act: QueuedAct): string => act.command.idempotencyKey;

const normalizeLegacyQueuedAct = (act: QueuedAct): QueuedAct => {
	const { command } = act;
	const hasLegacyAction = (command.action as string) === 'lift';
	const hasLegacyKind = (command.kind as string) === 'opt_out.lifted';
	const hasLegacyTarget = (command.target as string) === 'purpose:measurement';
	const hasLegacyDecision =
		Array.isArray(command.decisions) &&
		command.decisions.some(
			(d) =>
				d.operation === 'purpose:measurement' ||
				(d.purpose as string) === 'measurement'
		);
	if (
		!hasLegacyAction &&
		!hasLegacyKind &&
		!hasLegacyTarget &&
		!hasLegacyDecision
	) {
		return act;
	}
	const nextCommand = { ...command };
	if (hasLegacyAction) {
		nextCommand.action = 'opt-back-in';
	}
	if (hasLegacyKind) {
		nextCommand.kind = 'opt_out.opted_back_in';
	}
	if (hasLegacyTarget) {
		nextCommand.target = 'purpose:analytics';
	}
	if (hasLegacyDecision && Array.isArray(command.decisions)) {
		nextCommand.decisions = command.decisions.map((d) => ({
			...d,
			operation:
				d.operation === 'purpose:measurement'
					? 'purpose:analytics'
					: d.operation,
			purpose:
				(d.purpose as string) === 'measurement' ? 'analytics' : d.purpose,
		}));
	}
	return { ...act, command: nextCommand };
};

/**
 * A stored document; empty when absent or unreadable. Settled, repeated, or
 * pre-schema-3 acts (v: 1, token-based, or lacking valid `observed`/`shown`)
 * are safely discarded on read.
 */
const parse = function parse(raw: string | null): OutboxDoc {
	if (raw === null) {
		return emptyDoc();
	}
	try {
		const value = JSON.parse(raw) as Partial<OutboxDoc> | null;
		if (typeof value !== 'object' || value === null || value.v !== 3) {
			return emptyDoc();
		}
		const streams: Record<string, StreamLedger> = {};
		for (const [key, l] of Object.entries(value.streams ?? {})) {
			const ledger = ledgerOf(l);
			if (ledger) {
				streams[key] = ledger;
			}
		}
		const clearGen = num(value.clearGen);
		const seen = new Set<string>();
		const acts = (Array.isArray(value.acts) ? value.acts : [])
			.filter((a): a is QueuedAct => {
				if (!isValidQueuedAct(a)) {
					return false;
				}
				const k = a.command.idempotencyKey;
				if (seen.has(k)) {
					return false;
				}
				seen.add(k);
				return (
					typeof a.seq !== 'number' ||
					a.origin !== undefined ||
					!isSettled(streams[streamOfAct(a)], a.seq)
				);
			})
			// An act stored without its own clear generation has the document's.
			.map((a) =>
				normalizeLegacyQueuedAct(
					typeof a.clearGen === 'number' ? a : { ...a, clearGen }
				)
			);
		const doc: OutboxDoc = { acts, clearGen, streams, v: 3 };
		if (Array.isArray(value.listedStored)) {
			doc.listedStored = value.listedStored.filter(
				(k): k is string => typeof k === 'string'
			);
		}
		if (typeof value.fromPending === 'object' && value.fromPending !== null) {
			doc.fromPending = Object.fromEntries(
				Object.entries(value.fromPending).filter(
					(e): e is [string, number] => typeof e[1] === 'number'
				)
			);
		}
		const replacements = parseReplacements(value.replacements);
		if (replacements !== undefined) {
			doc.replacements = replacements;
		}
		if (typeof value.tab === 'string') {
			doc.tab = value.tab;
			doc.beat = num(value.beat);
			doc.next = Math.max(1, num(value.next));
			doc.origins = marksOf(value.origins);
		}
		return doc;
	} catch {
		return emptyDoc();
	}
};

const without = (act: QueuedAct): QueuedAct => {
	const { seq: _seq, origin: _origin, ...rest } = act;
	return rest;
};

/** The changes one transaction makes, against the latest stored documents. */
export interface OutboxTx {
	/** The clear generation storage holds (a clear this tab asked for counts once it is stored). */
	readonly clearGen: number;
	/** Stored acts in order, then this tab's unsaved ones. */
	acts: () => readonly QueuedAct[];
	/** Appends one act inside this transaction so it commits with the transaction's other changes. */
	append: (act: QueuedAct, prepare?: () => void) => void;
	/** Acts this tab built whose own append runs later: the mirror applies them, nothing else sees them. */
	appending: () => readonly QueuedAct[];
	find: (idempotencyKey: string) => QueuedAct | undefined;
	update: (idempotencyKey: string, patch: Partial<QueuedAct>) => void;
	/** Settles and drops one act. */
	remove: (idempotencyKey: string) => void;
	gen: (stream: string) => number;
	/** The generation the last clear left in a stream. */
	clearedGen: (stream: string) => number;
	setGen: (stream: string, gen: number) => void;
	/** The generation of a stream's last known-person acknowledgement. */
	personGen: (stream: string) => number;
	setPersonGen: (stream: string, gen: number) => void;
	/** The replacement subject id recorded for `from` (following chains), if any. */
	replacement: (from: string) => string | undefined;
	/**
	 * Records `proposed` as the replacement for `from` if none is recorded
	 * yet, returning the winning replacement and whether this call claimed it.
	 */
	claimReplacement: (
		from: string,
		proposed: string
	) => { to: string; claimed: boolean };
	/** Whether this tab may send the act: it is stored for every tab to send, its own, or a stale tab's. */
	claimable: (act: QueuedAct) => boolean;
	/** Whether no other tab can see the act yet: its write failed, or this transaction stores it. */
	unsaved: (idempotencyKey: string) => boolean;
	/** Whether this tab's pending key, as last written, lists the act: another tab may store it from there. */
	pendingListed: (idempotencyKey: string) => boolean;
	/** Per-tab documents: copies the acts of stale tabs that `take` accepts into this tab's document. */
	adopt: (take: (act: QueuedAct) => boolean) => void;
	/** Whether this transaction stores acts of a gone tab's pending key: none is sent before it is stored. */
	adopting: () => boolean;
	/** Whether this transaction stores the act from a gone tab's pending key: it keeps its place, unsent. */
	adopted: (act: QueuedAct) => boolean;
	/** Runs once this transaction is stored, still under the store lock; never if the write failed. */
	afterCommit: (run: () => void) => void;
	/** Runs if this transaction's write failed. */
	afterAbort: (run: () => void) => void;
}

export interface ClearRequest {
	/** The generation the session reset to when asked: acts it built from then on outlive this clear. */
	from: number;
	/** A generation the clear-generation authority already committed for this clear. */
	target?: number;
	/** Runs once the clear is stored, under the same lock, with the generation it stored. */
	cleanup?: (gen: number, from: number) => void;
}

export interface Outbox {
	readonly layout: OutboxLayout;
	/** Per-tab documents: whether this tab adopts stale tabs' acts (only with a clear-generation authority). */
	readonly adopts: boolean;
	/** This tab's document lives in its memory for the rest of the page (`detach`). */
	readonly detached: boolean;
	/** Whether this tab's latest transaction's write was stored. */
	readonly writable: boolean;
	/** This tab's view: stored acts in order, then its unsaved ones. */
	all: () => readonly QueuedAct[];
	/** Acts not yet acknowledged or settled. */
	open: () => readonly QueuedAct[];
	/** Acts the mirror re-applies (open, and refused restrictive ones). */
	mirrored: () => readonly QueuedAct[];
	/** Acts only this tab holds, in memory: their write failed (rule 6, storage unavailable). */
	unsaved: () => readonly QueuedAct[];
	/** The clear generation storage held when this tab last read it. */
	clearGen: () => number;
	/** The confirmed-state generation of a stream, as last read. */
	gen: (stream: string) => number;
	/** The generation the last clear left in a stream, as last read. */
	clearedGen: (stream: string) => number;
	/** The generation of a stream's last known-person acknowledgement, as last read. */
	personGen: (stream: string) => number;
	/** The replacement subject id recorded for `from` (following chains), as last read. */
	replacement: (from: string) => string | undefined;
	/** Whether a stored act of this stream and sequence was settled, as last read (shared document). */
	settled: (stream: string, seq: number) => boolean;
	/** Whether this tab may send the act, as last read. */
	claimable: (act: QueuedAct) => boolean;
	/** Whether this tab built the act in this page: it holds it unsaved, or stored it as its origin. */
	own: (act: QueuedAct) => boolean;
	/** Refreshes the view from storage (another tab's write). Writes nothing. */
	reload: () => void;
	/** Takes a clear generation the authority holds that storage may not show yet. */
	observeClear: (gen: number) => void;
	/**
	 * Shows the act at once, writes it to this tab's pending key, and stores
	 * it in the next transaction; resolves once tried. `prepare` runs first
	 * (the act's envelope body, so no other tab sees the act without it), and
	 * again in the transaction that stores the act.
	 */
	append: (act: QueuedAct, prepare?: () => void) => Promise<void>;
	/** Runs `change` synchronously on the latest documents under the store lock, then stores this tab's. */
	transact: <T>(change: (tx: OutboxTx) => T) => Promise<T>;
	update: (idempotencyKey: string, patch: Partial<QueuedAct>) => Promise<void>;
	/**
	 * `clear()` (rule 7): inside the transaction that stores it, takes the
	 * next clear generation above the one storage holds (or the authority's),
	 * drops every older act, then runs `cleanup` under the same lock.
	 * Resolves with the stored generation. Rejects when that write fails; the
	 * outbox keeps retrying it, and this tab's view leaves the cleared acts
	 * out meanwhile.
	 */
	clear: (request: ClearRequest) => Promise<number>;
	/**
	 * Defers this tab's transactions until a clear's generation is known
	 * (rule 7). Acts appended meanwhile stay in this tab's memory with no
	 * generation yet: no other clear drops them until `settle` gives them
	 * that clear's. Nothing reaches storage until `release`.
	 */
	hold: () => OutboxHold;
	/** Whether the act waits in this tab's memory for a held clear's generation. */
	awaitsClear: (act: QueuedAct) => boolean;
	/**
	 * The clear-generation authority is gone for the rest of the page while
	 * a clear waits for it (rule 6): this tab's document moves to its memory
	 * and is never written again, other tabs' documents are read only for
	 * their clear generation, and nothing is adopted. Only the acts appended
	 * under the latest hold stay; they take the returned generation, the one
	 * storage holds, since the clear never got one (rule 7): the next clear
	 * any tab stores is above it. Holds still need their `release`.
	 */
	detach: (subjectId?: string) => number;
	/**
	 * Whether a clear this tab asked for is not yet stored and has no
	 * authority's generation: it takes one above whatever storage holds then.
	 */
	readonly clearPending: boolean;
	/**
	 * Once detached, a clear only this page's memory can make: every act it
	 * holds is dropped, and the generation stays the one storage holds.
	 */
	forget: () => void;
	/**
	 * Once detached, stores a state generation this page committed in its
	 * own stored document, its acts and heartbeat as they were, so other
	 * tabs see a record below it as behind. Returns whether it was stored.
	 */
	markGen: (stream: string, gen: number, person: boolean) => boolean;
	/**
	 * Once detached: the highest state generation of a stream that stored
	 * documents of this clear hold now (other tabs' commits, and this page's
	 * marks); 0 otherwise.
	 */
	storedGen: (stream: string) => number;
	/** Resolves once every transaction asked for so far has run. */
	idle: () => Promise<void>;
	/**
	 * Per-tab documents, as the page goes away: removes this tab's document
	 * if nothing depends on it (no act, no settlement another document's
	 * copy needs, no generation others lack). No tab removes another's.
	 */
	retire: () => void;
	/** Diagnostics for dropped acts. */
	onDrop?: (act: QueuedAct, reason: string) => void;
	/** Diagnostics for an act whose write failed: it lives only in this tab's memory. */
	onUnsaved?: (act: QueuedAct) => void;
}

export interface OutboxHold {
	/** The clear's generation: every act appended under the hold takes it. */
	settle: (clearGen: number) => void;
	/** The clear could not be stored yet: acts under the hold are reported as not durable (rule 6). */
	fail: () => void;
	release: () => void;
}

export type OutboxLayout = 'shared' | 'tab';

/** UTF-8 bytes of a JSON value. */
export const jsonBytes = (value: unknown): number =>
	utf8Encode(JSON.stringify(value)).length;

/** Bounds (rule 5): drop the oldest expanding act; never a restrictive one. */
const enforceBounds = function enforceBounds(
	doc: OutboxDoc,
	drop: (act: QueuedAct) => void
): void {
	const tooBig = (): boolean =>
		doc.acts.length > OUTBOX_MAX_ACTS || jsonBytes(doc.acts) > OUTBOX_MAX_BYTES;
	while (tooBig()) {
		const index = doc.acts.findIndex((a) => !isRestrictive(a));
		if (index === -1) {
			break;
		}
		const [dropped] = doc.acts.splice(index, 1);
		if (dropped) {
			drop(dropped);
		}
	}
};

export interface OutboxOptions {
	store: KeyValueStore | null;
	key: string;
	/** The cross-tab store lock of the shared document; `null` serializes within this outbox only. */
	lock?: TabLock | null;
	/** `tab`: without Web Locks each tab writes only its own document (rule 6). */
	layout?: OutboxLayout;
	/** This tab's id, for its own document. */
	tab?: string;
	/** Per-tab documents: adopt stale tabs' acts (default true; only with a clear-generation authority). */
	adopt?: boolean;
	now?: () => number;
	/** Waits before retrying a store lock another tab holds. */
	pause?: (ms: number) => Promise<void>;
	/** Schedules heartbeats and clear retries; `null` leaves them to later transactions. */
	setTimer?: ((run: () => void, ms: number) => unknown) | null;
	/**
	 * Shared layout only: whether every stream ledger in `streams` is already
	 * carried by the stored record, allowing an idle outbox document (`acts: []`,
	 * `clearGen: 0`, no pending/replacement metadata) to be removed from storage.
	 */
	canCompact?: (streams: Readonly<Record<string, StreamLedger>>) => boolean;
}

const RETRY_LOCK_MS = 30;
const RETRY_CLEAR_MS = 1000;

/** Another tab's document, as read in this transaction. */
interface OtherDoc {
	key: string;
	doc: OutboxDoc;
	stale: boolean;
}

/** Storage as one transaction reads it. */
interface World {
	/** The raw JSON read from `ownKey`, or `null` when absent. */
	raw: string | null;
	/** The document this tab writes: the shared one, or its own. */
	doc: OutboxDoc;
	others: OtherDoc[];
	/** The clear generation storage holds, before a clear this tab asked for. */
	stored: number;
	/** Other tabs' acts their own transaction has not stored yet, from their pending keys. */
	pending: QueuedAct[];
	/** Those of tabs gone (their key not rewritten for `PENDING_STALE_MS`): any tab stores them. */
	stalePending: Set<string>;
	/** Stale pending keys as read whose acts storage records: removed by this transaction. */
	pendingKeys: { key: string; raw: string }[];
}

/** A pending key: when its tab last wrote it, and its acts. */
interface PendingDoc {
	at: number;
	acts: QueuedAct[];
}

/** A pending key's contents; no acts when it is unreadable. */
const parsePending = function parsePending(raw: string): PendingDoc {
	try {
		const value = JSON.parse(raw) as Partial<PendingDoc> | null;
		const acts = Array.isArray(value?.acts) ? value.acts : [];
		return {
			acts: acts.filter(isValidQueuedAct),
			at: num(value?.at),
		};
	} catch {
		return { acts: [], at: 0 };
	}
};

export const storeKeys = function storeKeys(store: KeyValueStore): string[] {
	const out: string[] = [];
	try {
		const count = store.length ?? 0;
		for (let i = 0; i < count; i += 1) {
			const k = store.key?.(i);
			if (typeof k === 'string') {
				out.push(k);
			}
		}
	} catch {
		// Not enumerable: only this tab's own document is read.
	}
	return out;
};

/** Per-tab documents in order: each origin's acts by sequence, origins merged by creation time. */
export const interleave = function interleave(
	acts: readonly QueuedAct[]
): QueuedAct[] {
	const groups = new Map<string, QueuedAct[]>();
	for (const act of acts) {
		const origin = act.origin ?? '';
		const group = groups.get(origin) ?? [];
		group.push(act);
		groups.set(origin, group);
	}
	const queues = [...groups.entries()]
		.sort(([a], [b]) => Number(a > b) - Number(a < b))
		.map(([, group]) => group.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)));
	const out: QueuedAct[] = [];
	for (;;) {
		let best: QueuedAct[] | undefined;
		let bestAt = Number.POSITIVE_INFINITY;
		for (const queue of queues) {
			const [head] = queue;
			if (head !== undefined && head.createdAt < bestAt) {
				best = queue;
				bestAt = head.createdAt;
			}
		}
		const next = best?.shift();
		if (next === undefined) {
			return out;
		}
		out.push(next);
	}
};

export const createOutbox = function createOutbox(
	options: OutboxOptions
): Outbox {
	const { store, key } = options;
	const lock = options.lock ?? null;
	const layout: OutboxLayout =
		options.layout === 'tab' && store !== null ? 'tab' : 'shared';
	const tab = options.tab ?? 'tab';
	let adopts = layout === 'tab' && options.adopt !== false;
	let detached = false;
	const prefix = `${key}:`;
	const ownKey = layout === 'tab' ? `${prefix}${tab}` : key;
	/**
	 * Each tab's acts not yet stored by a transaction, under its own key and
	 * written at once: the store lock may be granted only after the page is
	 * gone, and a reload must not lose a choice. Only that tab writes it.
	 */
	const pendingPrefix = `${key}-pending:`;
	const ownPendingKey = `${pendingPrefix}${tab}`;
	const now = options.now ?? (() => Date.now());
	const setTimer = options.setTimer ?? null;
	const pause =
		options.pause ??
		((ms: number) =>
			new Promise<void>((resolve) => {
				globalThis.setTimeout(resolve, ms);
			}));
	let memory: string | null = null;
	const read = (k: string): string | null => {
		if (store === null || (detached && k === ownKey)) {
			return k === ownKey ? memory : null;
		}
		try {
			return store.getItem(k);
		} catch {
			return null;
		}
	};
	const write = (value: string): boolean => {
		if (store === null || detached) {
			memory = value;
			return true;
		}
		try {
			store.setItem(ownKey, value);
			return true;
		} catch {
			return false;
		}
	};
	let highestClear = 0;
	let writable = true;
	let pendingWritten: string | null = null;
	let pendingAt = 0;
	let pendingBeat = false;
	/** The next sequence this tab gives its own acts (per-tab documents). */
	let nextSeq = 1;
	let unsaved: QueuedAct[] = [];
	/** Unsaved acts whose own append is still pending. */
	const appending = new Set<string>();
	/** Unsaved acts already reported. */
	const reported = new Set<string>();
	/** Holds whose clear has no generation yet, latest last, with the acts appended under each. */
	const barriers: { keys: Set<string>; failed: boolean }[] = [];
	const barred = (act: QueuedAct): boolean =>
		barriers.some((b) => b.keys.has(keyOf(act)));
	let onDrop: Outbox['onDrop'];
	let onUnsaved: Outbox['onUnsaved'];

	/**
	 * Stores this tab's unsaved acts under its pending key, or removes the
	 * key once there are none. An act built under a clear not yet stored
	 * stays out: until that clear has its generation no other tab can tell
	 * whether a clear drops it (rule 7). A page without timers writes none:
	 * it cannot keep the key fresh, and another tab would take its acts
	 * while it still holds them.
	 */
	const writePending = (): void => {
		if (
			store === null ||
			detached ||
			layout !== 'shared' ||
			setTimer === null
		) {
			return;
		}
		// A settled act is this tab's alone: no other tab stores it from here.
		const shown = unsaved.filter(
			(a) => isMirrored(a) && !barred(a) && (a.clearGen ?? 0) <= highestClear
		);
		const acts = shown.length === 0 ? null : JSON.stringify(shown);
		// Rewritten while this tab holds them, whether or not a write fails, so no other tab takes it for gone.
		if (acts !== null && !pendingBeat) {
			pendingBeat = true;
			setTimer(() => {
				pendingBeat = false;
				writePending();
			}, TAB_HEARTBEAT_MS);
		}
		if (
			acts === pendingWritten &&
			(acts === null || now() - pendingAt < TAB_HEARTBEAT_MS)
		) {
			return;
		}
		const raw =
			acts === null ? null : JSON.stringify({ acts: shown, at: now() });
		try {
			if (raw === null) {
				store.removeItem(ownPendingKey);
			} else {
				store.setItem(ownPendingKey, raw);
			}
			pendingWritten = acts;
			pendingAt = now();
		} catch {
			// Storage full: the acts stay in this tab's memory, reported as not durable, and the key as
			// last written. The next transaction records what it lists that this tab no longer holds.
		}
	};
	/** One clear not yet stored; clears asked for meanwhile join it. */
	let pendingClear: {
		/** The latest generation the session reset to for it. */
		from: number;
		/** The authority's generation, if it gave one. */
		target: number;
		/** The generation it stores: taken in each transaction from the one storage holds then. */
		goal: number;
		cleanups: NonNullable<ClearRequest['cleanup']>[];
		waiters: {
			resolve: (gen: number) => void;
			reject: (error: unknown) => void;
		}[];
	} | null = null;

	const settleIn = (w: World, act: QueuedAct): void => {
		if (act.seq === undefined) {
			return;
		}
		if (layout === 'tab') {
			const origin = act.origin ?? '';
			const origins = w.doc.origins ?? {};
			w.doc.origins = origins;
			const marks = origins[origin] ?? { at: 0, exceptions: [], settled: 0 };
			marks.at = now();
			advance(marks, [act.seq]);
			origins[origin] = marks;
			return;
		}
		const ledger = w.doc.streams[streamOfAct(act)];
		if (ledger !== undefined) {
			advance(ledger, [act.seq]);
		}
	};

	/** Whether a copy of this act is settled or cleared, as this world reads it. */
	const hidden = (w: World, act: QueuedAct): boolean =>
		(act.clearGen ?? 0) < w.doc.clearGen ||
		(layout === 'tab' &&
			act.seq !== undefined &&
			covers(w.doc.origins?.[act.origin ?? ''], act.seq));

	const ledgerFor = (w: World, stream: string): StreamLedger => {
		const ledger = w.doc.streams[stream] ?? {
			exceptions: [],
			gen: 0,
			next: 1,
			settled: 0,
		};
		w.doc.streams[stream] = ledger;
		return ledger;
	};

	/** Stores clear generation `target`: every act built under an older one is dropped (rule 7). */
	const applyClear = (w: World, target: number): void => {
		if (w.doc.clearGen >= target) {
			return;
		}
		w.doc.clearGen = target;
		delete w.doc.replacements;
		for (const ledger of Object.values(w.doc.streams)) {
			ledger.gen += 1;
			ledger.clearedGen = ledger.gen;
		}
		const kept: QueuedAct[] = [];
		for (const act of w.doc.acts) {
			if ((act.clearGen ?? 0) >= target) {
				kept.push(act);
			} else {
				settleIn(w, act);
			}
		}
		w.doc.acts = kept;
	};

	/** Joins the other tabs' documents into this tab's (per-tab documents). */
	const join = (
		doc: OutboxDoc,
		others: readonly OtherDoc[],
		stored: number
	) => {
		doc.tab = tab;
		doc.next = Math.max(doc.next ?? 1, nextSeq);
		// Generations from before the newest clear are not this clear's: a late answer stored under an older
		// one, or this tab's own from before it saw the clear, never counts after it.
		if (doc.clearGen < stored) {
			delete doc.replacements;
			for (const ledger of Object.values(doc.streams)) {
				ledger.gen = 0;
				ledger.personGen = 0;
				ledger.clearedGen = 0;
			}
		}
		const origins = doc.origins ?? {};
		doc.origins = origins;
		const mergedReplacements: Record<string, SubjectReplacement> = {};
		mergeReplacements(mergedReplacements, doc.replacements);
		for (const other of others) {
			for (const [origin, marks] of Object.entries(other.doc.origins ?? {})) {
				const mine = origins[origin] ?? { at: 0, exceptions: [], settled: 0 };
				mine.at = Math.max(mine.at, marks.at);
				mine.settled = Math.max(mine.settled, marks.settled);
				advance(mine, marks.exceptions);
				origins[origin] = mine;
			}
			if (other.doc.clearGen < stored) {
				continue;
			}
			mergeReplacements(mergedReplacements, other.doc.replacements);
			for (const [stream, l] of Object.entries(other.doc.streams)) {
				const mine = doc.streams[stream] ?? {
					...l,
					exceptions: [],
					settled: 0,
				};
				mine.gen = Math.max(mine.gen, l.gen);
				mine.personGen = Math.max(mine.personGen ?? 0, l.personGen ?? 0);
				mine.clearedGen = Math.max(mine.clearedGen ?? 0, l.clearedGen ?? 0);
				doc.streams[stream] = mine;
			}
		}
		if (Object.keys(mergedReplacements).length > 0) {
			doc.replacements = mergedReplacements;
		} else {
			delete doc.replacements;
		}
	};

	/**
	 * A clear not yet stored, applied to this world: its generation is the
	 * authority's when it gave one (IndexedDB already serialised it, and a
	 * tab that saw it may have stored it), else the next above the one
	 * storage holds now; and at least the latest the session reset to, so
	 * acts built between two clears asked for at once go with the second.
	 * When another tab's clear this tab had not seen was stored first, the
	 * generation is above the one the session reset to, and acts it built
	 * meanwhile are dropped too: no tab can tell whether that clear was
	 * asked for before them (rule 7).
	 */
	const applyPending = (w: World): number => {
		if (pendingClear === null) {
			return w.stored;
		}
		pendingClear.goal = Math.max(
			pendingClear.target > 0 ? pendingClear.target : w.stored + 1,
			pendingClear.from
		);
		applyClear(w, pendingClear.goal);
		return Math.max(pendingClear.goal, w.doc.clearGen);
	};

	/**
	 * Other tabs' acts their own transaction has not stored yet, from their
	 * pending keys (shared document): shown at once, and stored by any tab
	 * once that tab's key is stale.
	 */
	const readPending = (w: World, cleared: number): void => {
		if (store === null || detached || layout !== 'shared') {
			return;
		}
		const { doc } = w;
		const recorded = new Set([
			...doc.acts.map(keyOf),
			...Object.keys(doc.fromPending ?? {}),
			...(doc.listedStored ?? []),
		]);
		const known = new Set([...recorded, ...unsaved.map(keyOf)]);
		for (const k of storeKeys(store)) {
			const pendingRaw =
				k.startsWith(pendingPrefix) && k !== ownPendingKey ? read(k) : null;
			if (pendingRaw === null) {
				continue;
			}
			const pendingDoc = parsePending(pendingRaw);
			const stale = now() - pendingDoc.at > PENDING_STALE_MS;
			// Removed only once storage, as read here, records every act it lists: never in the write
			// that stores them, which another tab may see after the removal.
			if (stale && pendingDoc.acts.every((a) => recorded.has(keyOf(a)))) {
				w.pendingKeys.push({ key: k, raw: pendingRaw });
			}
			for (const act of pendingDoc.acts) {
				if (!known.has(keyOf(act)) && (act.clearGen ?? 0) >= cleared) {
					known.add(keyOf(act));
					w.pending.push(act);
					if (stale) {
						w.stalePending.add(keyOf(act));
					}
				}
			}
		}
	};

	const load = (): World => {
		const raw = read(ownKey);
		const doc = parse(raw);
		const others: OtherDoc[] = [];
		/** Detached: the clear generations other tabs stored, without their acts. */
		let othersCleared = 0;
		if (layout === 'tab' && store !== null) {
			const at = now();
			for (const k of storeKeys(store)) {
				const otherRaw = k.startsWith(prefix) && k !== ownKey ? read(k) : null;
				if (otherRaw !== null) {
					const other = parse(otherRaw);
					if (detached) {
						othersCleared = Math.max(othersCleared, other.clearGen);
						continue;
					}
					others.push({
						doc: other,
						key: k,
						stale: at - (other.beat ?? 0) > TAB_STALE_MS,
					});
				}
			}
			// Live tabs first: their copy of an act is the current one.
			others.sort((a, b) => (b.doc.beat ?? 0) - (a.doc.beat ?? 0));
		}
		const stored = Math.max(
			highestClear,
			doc.clearGen,
			othersCleared,
			...others.map((o) => o.doc.clearGen)
		);
		if (layout === 'tab' && store !== null) {
			join(doc, others, stored);
		}
		// A wiped store never takes the clear generation back.
		highestClear = stored;
		doc.clearGen = stored;
		const w: World = {
			doc,
			others,
			pending: [],
			pendingKeys: [],
			raw,
			stalePending: new Set(),
			stored,
		};
		doc.acts = doc.acts.filter((a) => !hidden(w, a));
		const cleared = applyPending(w);
		readPending(w, cleared);
		unsaved = unsaved.filter((a) => {
			// Another tab took it from this tab's pending key: its copy is the one now.
			if (doc.fromPending?.[keyOf(a)] !== undefined) {
				appending.delete(keyOf(a));
				return false;
			}
			if (barred(a) || (a.clearGen ?? 0) >= cleared) {
				return true;
			}
			appending.delete(keyOf(a));
			onDrop?.(a, 'cleared');
			return false;
		});
		return w;
	};

	/**
	 * A refused act with what every copy this world reads answered: each
	 * tab stores the answers it settled in its own copy (per-tab documents).
	 */
	const withAnswers = (w: World, act: QueuedAct): QueuedAct => {
		if (layout === 'shared' || act.status !== 'rejected') {
			return act;
		}
		const k = keyOf(act);
		const answered = new Set(act.answered);
		for (const d of [w.doc, ...w.others.map((o) => o.doc)]) {
			for (const copy of d.acts) {
				if (
					keyOf(copy) === k &&
					Array.isArray(copy.answered) &&
					!hidden(w, copy)
				) {
					for (const answer of copy.answered) {
						answered.add(answer);
					}
				}
			}
		}
		return answered.size === (act.answered?.length ?? 0)
			? act
			: { ...act, answered: [...answered] };
	};

	/** Stored acts in order, each once: this tab's copy, else the copy of the most recently live tab, with every copy's answers. */
	const visibleOf = (w: World): QueuedAct[] => {
		if (layout === 'shared') {
			return w.pending.length === 0
				? w.doc.acts
				: [...w.doc.acts, ...w.pending];
		}
		const seen = new Set(w.doc.acts.map(keyOf));
		const acts = [...w.doc.acts];
		for (const other of w.others) {
			for (const act of other.doc.acts) {
				if (!seen.has(keyOf(act)) && !hidden(w, act)) {
					seen.add(keyOf(act));
					acts.push(act);
				}
			}
		}
		return interleave(acts.map((a) => withAnswers(w, a)));
	};

	const ownIn = (w: World, act: QueuedAct): boolean => {
		const k = keyOf(act);
		return (
			unsaved.some((a) => keyOf(a) === k) ||
			w.doc.acts.some((a) => keyOf(a) === k && (a.origin ?? tab) === tab)
		);
	};

	const claimableIn = (w: World, act: QueuedAct): boolean => {
		const k = keyOf(act);
		if (ownIn(w, act)) {
			return true;
		}
		// Another tab's act not stored yet: that tab stores it, or another once it is gone; no tab sends it before.
		if (w.pending.some((a) => keyOf(a) === k)) {
			return false;
		}
		if (layout === 'shared') {
			return true;
		}
		return (
			adopts &&
			(w.doc.acts.some((a) => keyOf(a) === k) ||
				w.others.some((o) => o.stale && o.doc.acts.some((a) => keyOf(a) === k)))
		);
	};

	let view = load();
	const pending: {
		change: (tx: OutboxTx) => unknown;
		/** The unsaved act this change stores first. */
		append?: string;
		resolve: (value: unknown) => void;
		reject: (error: unknown) => void;
	}[] = [];
	let draining: Promise<void> | null = null;
	let holds = 0;
	let held: { until: Promise<void>; release: () => void } | null = null;
	let beating = false;
	let retrying = false;

	const later = (ms: number, run: () => void): boolean => {
		if (setTimer === null) {
			return false;
		}
		setTimer(run, ms);
		return true;
	};

	// oxlint-disable-next-line max-statements, complexity -- One transaction: read, change, bound, write, then what follows the write.
	const runPending = (): void => {
		const w = load();
		const { doc } = w;
		const moved = new Set<string>();
		/** Acts this transaction stores from this tab's own memory: its pending key may list them. */
		const ownStored = new Set<string>();
		/** Acts this transaction takes from a gone tab's pending key: no tab sends one before it is stored. */
		const adopting = new Set<string>();
		// This tab's pending key could not be rewritten: what it still lists that this tab no longer holds
		// was stored or settled, and no tab takes it from there.
		if (layout === 'shared' && pendingWritten !== null) {
			const holding = new Set(unsaved.map(keyOf));
			for (const act of JSON.parse(pendingWritten) as QueuedAct[]) {
				if (!holding.has(keyOf(act))) {
					doc.fromPending = { ...doc.fromPending, [keyOf(act)]: now() };
				}
			}
		}
		const commits: (() => void)[] = [];
		const aborts: (() => void)[] = [];
		const place = (act: QueuedAct): void => {
			if (layout === 'tab') {
				const seq = doc.next ?? 1;
				doc.next = seq + 1;
				nextSeq = seq + 1;
				doc.acts.push({ ...act, origin: tab, seq });
			} else {
				const ledger = ledgerFor(w, streamOfAct(act));
				const seq = ledger.next;
				ledger.next += 1;
				doc.acts.push({ ...act, seq });
			}
		};
		/**
		 * Stores one unsaved act: next in its stream (shared) or in this tab's
		 * acts. One left `sent`, or a refused restrictive one the mirror still
		 * applies, goes too, so a later act never takes its place; a settled
		 * one is this tab's alone.
		 */
		const moveIn = (k: string): void => {
			const act = unsaved.find((a) => keyOf(a) === k);
			if (act === undefined || !isMirrored(act)) {
				return;
			}
			unsaved = unsaved.filter((a) => a !== act);
			// Another tab stored it from this tab's pending key: that copy is the one, or it settled.
			if (
				visibleOf(w).some((a) => keyOf(a) === k) ||
				doc.fromPending?.[k] !== undefined ||
				doc.listedStored?.includes(k) === true
			) {
				return;
			}
			place(act);
			moved.add(k);
			ownStored.add(k);
		};
		// Acts of a tab gone before its transaction ran, from its pending key: stored like a stale tab's, by a
		// tab whose writes are stored (one whose last write failed would hold them up behind it).
		if (layout === 'shared' && writable) {
			for (const act of w.pending) {
				if (w.stalePending.has(keyOf(act)) && isMirrored(act)) {
					place(act);
					adopting.add(keyOf(act));
					doc.fromPending = { ...doc.fromPending, [keyOf(act)]: now() };
				}
			}
			w.pending = w.pending.filter((a) => !w.stalePending.has(keyOf(a)));
			w.stalePending.clear();
		}
		// Acts an earlier write failed to store go in first, in the order this tab built them.
		for (const act of [...unsaved]) {
			if (!appending.has(keyOf(act))) {
				moveIn(keyOf(act));
			}
		}
		// An act whose own append is still ahead is not in storage's order yet: no change sees it.
		const failed = () => unsaved.filter((a) => !appending.has(keyOf(a)));
		const find = (k: string): QueuedAct | undefined => {
			const own = doc.acts.find((a) => keyOf(a) === k);
			return (
				(own === undefined ? undefined : withAnswers(w, own)) ??
				visibleOf(w).find((a) => keyOf(a) === k) ??
				failed().find((a) => keyOf(a) === k)
			);
		};
		const tx: OutboxTx = {
			acts: () => [...visibleOf(w), ...failed()],
			adopt(take) {
				if (!adopts) {
					return;
				}
				const mine = new Set(doc.acts.map(keyOf));
				for (const other of w.others) {
					if (!other.stale) {
						continue;
					}
					for (const act of other.doc.acts) {
						if (!mine.has(keyOf(act)) && !hidden(w, act) && take(act)) {
							mine.add(keyOf(act));
							// Its sender is gone: the act is replayed unchanged.
							doc.acts.push(
								act.status === 'sent' ? { ...act, status: 'queued' } : act
							);
						}
					}
				}
			},
			adopted: (act) => adopting.has(keyOf(act)),
			adopting: () => adopting.size > 0,
			afterAbort(run) {
				aborts.push(run);
			},
			afterCommit(run) {
				commits.push(run);
			},
			append(act, prepare) {
				const k = keyOf(act);
				try {
					prepare?.();
				} catch {
					// Its act is stored all the same.
				}
				if (visibleOf(w).some((a) => keyOf(a) === k)) {
					return;
				}
				place(without(act));
				moved.add(k);
				ownStored.add(k);
			},
			appending: () => unsaved.filter((a) => appending.has(keyOf(a))),
			claimReplacement(from, proposed) {
				const existing = resolveReplacement(doc.replacements, from);
				if (existing !== undefined) {
					return { claimed: false, to: existing };
				}
				const replacements = doc.replacements ?? {};
				replacements[from] = { at: now(), to: proposed };
				doc.replacements = replacements;
				return { claimed: true, to: proposed };
			},
			claimable: (act) => claimableIn(w, act),
			get clearGen() {
				return w.stored;
			},
			clearedGen: (stream) => doc.streams[stream]?.clearedGen ?? 0,
			find,
			gen: (stream) => doc.streams[stream]?.gen ?? 0,
			pendingListed: (k) =>
				pendingWritten !== null &&
				(JSON.parse(pendingWritten) as QueuedAct[]).some((a) => keyOf(a) === k),
			personGen: (stream) => doc.streams[stream]?.personGen ?? 0,
			remove(k) {
				const act = find(k);
				if (act !== undefined && !unsaved.includes(act)) {
					settleIn(w, act);
					doc.acts = doc.acts.filter((a) => keyOf(a) !== k);
					moved.delete(k);
				}
				unsaved = unsaved.filter((a) => keyOf(a) !== k);
			},
			replacement: (from) => resolveReplacement(doc.replacements, from),
			setGen(stream, gen) {
				const ledger = ledgerFor(w, stream);
				ledger.gen = Math.max(ledger.gen, gen);
			},
			setPersonGen(stream, gen) {
				const ledger = ledgerFor(w, stream);
				ledger.personGen = Math.max(ledger.personGen ?? 0, gen);
			},
			// Moved in by this transaction: stored only if its write succeeds.
			unsaved: (k) => moved.has(k) || unsaved.some((a) => keyOf(a) === k),
			update(k, patch) {
				const apply = (a: QueuedAct) =>
					keyOf(a) === k ? { ...a, ...patch } : a;
				const index = doc.acts.findIndex((a) => keyOf(a) === k);
				if (index !== -1) {
					doc.acts = doc.acts.map(apply);
				} else if (!unsaved.some((a) => keyOf(a) === k)) {
					// Another tab's copy: this tab's document takes it over with the change.
					const act = visibleOf(w).find((a) => keyOf(a) === k);
					if (act !== undefined) {
						doc.acts.push(apply(act));
					}
				}
				unsaved = unsaved.map(apply);
			},
		};
		const batch = pending.splice(0);
		const outcomes = batch.map((p) => {
			try {
				if (p.append !== undefined) {
					appending.delete(p.append);
					moveIn(p.append);
				}
				return { ok: true as const, value: p.change(tx) };
			} catch (error) {
				return { error, ok: false as const };
			}
		});
		enforceBounds(doc, (a) => {
			settleIn(w, a);
			moved.delete(keyOf(a));
			onDrop?.(a, 'outbox-overflow');
		});
		// Shared document: every sequence below the lowest one still held has left, so the watermark rises to it.
		const lowest = new Map<string, number>();
		const hold = (group: string, seq: number | undefined) => {
			if (seq !== undefined) {
				lowest.set(group, Math.min(lowest.get(group) ?? seq, seq));
			}
		};
		if (layout === 'tab') {
			doc.beat = now();
			for (const d of [doc, ...w.others.map((o) => o.doc)]) {
				for (const a of d.acts) {
					hold(a.origin ?? '', a.seq);
				}
			}
			// Another tab's copy may not have reached this tab yet: marks only grow, and go only
			// long after the last settlement, once no document this tab reads holds that origin's acts.
			doc.origins = Object.fromEntries(
				Object.entries(doc.origins ?? {}).filter(
					([origin, marks]) =>
						lowest.has(origin) || now() - marks.at <= EXPANDING_RETRY_WINDOW_MS
				)
			);
		} else {
			for (const a of doc.acts) {
				hold(streamOfAct(a), a.seq);
			}
			// Under the store lock no stale document is ever written back: a sequence below `next` is
			// settled exactly when no act holds it, so exceptions above the watermark need not be kept.
			for (const [stream, ledger] of Object.entries(doc.streams)) {
				ledger.settled = Math.max(
					ledger.settled,
					(lowest.get(stream) ?? ledger.next) - 1
				);
				ledger.exceptions = [];
			}
		}
		/** Acts some pending key in storage lists. */
		const listed = new Set<string>();
		if (layout === 'shared' && store !== null && !detached) {
			for (const k of storeKeys(store)) {
				const raw = k.startsWith(pendingPrefix) ? read(k) : null;
				for (const act of raw === null ? [] : parsePending(raw).acts) {
					listed.add(keyOf(act));
				}
			}
			const still = [
				...new Set([...(doc.listedStored ?? []), ...ownStored]),
			].filter((k) => listed.has(k));
			if (still.length > 0) {
				doc.listedStored = still;
			} else {
				delete doc.listedStored;
			}
		}
		if (doc.fromPending !== undefined) {
			// A marker whose act a pending key still lists stays past the window and the cap,
			// or the next read would take that act back in; pending keys bound how many there are.
			const entries = Object.entries(doc.fromPending);
			const kept = [
				...entries.filter(([k]) => listed.has(k)),
				...entries
					.filter(
						([k, at]) =>
							!listed.has(k) && now() - at <= EXPANDING_RETRY_WINDOW_MS
					)
					.sort(([, x], [, y]) => y - x)
					.slice(0, OUTBOX_MAX_ACTS),
			];
			if (kept.length > 0) {
				doc.fromPending = Object.fromEntries(kept);
			} else {
				delete doc.fromPending;
			}
		}
		if (doc.replacements !== undefined) {
			const kept = Object.entries(doc.replacements)
				.filter(([, entry]) => now() - entry.at <= EXPANDING_RETRY_WINDOW_MS)
				.sort(([, a], [, b]) => b.at - a.at)
				.slice(0, OUTBOX_MAX_REPLACEMENTS);
			if (kept.length > 0) {
				doc.replacements = Object.fromEntries(kept);
			} else {
				delete doc.replacements;
			}
		}
		const clearing = pendingClear;
		const idleEmpty =
			writable &&
			clearing === null &&
			doc.acts.length === 0 &&
			doc.clearGen === 0 &&
			Object.keys(doc.origins ?? {}).length === 0 &&
			doc.fromPending === undefined &&
			doc.listedStored === undefined &&
			doc.replacements === undefined;
		const emptyUnwritten =
			w.raw === null && idleEmpty && Object.keys(doc.streams).length === 0;
		const canCompactIdle =
			layout === 'shared' &&
			!detached &&
			store !== null &&
			idleEmpty &&
			unsaved.length === 0 &&
			(Object.keys(doc.streams).length === 0 ||
				(options.canCompact?.(doc.streams) ?? false));
		let stored: boolean;
		if (emptyUnwritten || (canCompactIdle && w.raw === null)) {
			stored = true;
		} else if (canCompactIdle) {
			try {
				store.removeItem(ownKey);
				stored = true;
			} catch {
				stored = write(JSON.stringify(doc));
			}
		} else {
			stored = write(JSON.stringify(doc));
		}
		writable = stored;
		// A gone tab's key, unchanged since read, whose acts storage recorded before this write.
		for (const { key: k, raw } of stored && layout === 'shared'
			? w.pendingKeys
			: []) {
			if (read(k) === raw) {
				try {
					store?.removeItem(k);
				} catch {
					// Read again by the next transaction, which finds its acts stored.
				}
			}
		}
		if (stored) {
			highestClear = Math.max(highestClear, doc.clearGen);
			w.stored = doc.clearGen;
			view = w;
			if (clearing !== null && doc.clearGen >= clearing.goal) {
				pendingClear = null;
				// Before what this transaction's other changes run after it: they follow the clear.
				commits.unshift(
					...clearing.cleanups.map(
						(cleanup) => () => cleanup(clearing.goal, clearing.from)
					)
				);
			}
			for (const run of commits) {
				try {
					run();
				} catch {
					// What follows a write never undoes it.
				}
			}
			if (clearing !== null && pendingClear === null) {
				for (const waiter of clearing.waiters) {
					waiter.resolve(clearing.goal);
				}
			}
		} else {
			// Not stored: the acts this tab moved in stay with it, unsaved.
			const back = doc.acts.filter((a) => moved.has(keyOf(a))).map(without);
			unsaved = [...back, ...unsaved];
			view = load();
			for (const run of aborts) {
				try {
					run();
				} catch {
					// What follows a failed write never fails the transaction's callers.
				}
			}
			if (clearing !== null) {
				const error = new Error('outbox-write-failed');
				for (const waiter of clearing.waiters.splice(0)) {
					waiter.reject(error);
				}
				if (!retrying) {
					retrying = later(RETRY_CLEAR_MS, () => {
						retrying = false;
						// oxlint-disable-next-line no-use-before-define -- The retry is one more transaction.
						nudge();
					});
				}
			}
		}
		for (const act of unsaved) {
			if (!appending.has(keyOf(act)) && !reported.has(keyOf(act))) {
				reported.add(keyOf(act));
				onUnsaved?.(act);
			}
		}
		if (
			stored &&
			layout === 'tab' &&
			!detached &&
			doc.acts.length > 0 &&
			!beating
		) {
			beating = later(TAB_HEARTBEAT_MS, () => {
				beating = false;
				// oxlint-disable-next-line no-use-before-define -- A heartbeat is one more transaction.
				nudge();
			});
		}
		writePending();
		for (const [index, p] of batch.entries()) {
			const outcome = outcomes[index];
			if (outcome?.ok) {
				p.resolve(outcome.value);
			} else {
				p.reject(outcome?.error);
			}
		}
	};

	/** Runs every waiting change, unless a hold began while the lock was awaited: its acts wait for it. */
	const runUnheld = (): void => {
		while (pending.length > 0) {
			if (held !== null) {
				return;
			}
			runPending();
		}
	};

	const drain = (): Promise<void> => {
		if (draining !== null) {
			return draining;
		}
		draining = (async () => {
			// Starts after `draining` is set, so a change asked for meanwhile joins this run.
			await Promise.resolve();
			try {
				while (pending.length > 0) {
					if (held !== null) {
						// oxlint-disable-next-line no-await-in-loop -- Nothing is stored until the hold ends.
						await held.until;
						continue;
					}
					if (lock === null) {
						runPending();
						continue;
					}
					// oxlint-disable-next-line no-await-in-loop -- One holder at a time; each try waits for the last.
					const ran = await lock.run(runUnheld);
					if (!ran) {
						// oxlint-disable-next-line no-await-in-loop -- Waits for the other tab's change to finish.
						await pause(RETRY_LOCK_MS);
					}
				}
			} catch (error) {
				// The lock itself failed: every change still waiting fails with it.
				// An act it would have stored stays unsaved, so the next transaction
				// stores it like an act whose write failed.
				for (const p of pending.splice(0)) {
					if (p.append !== undefined) {
						appending.delete(p.append);
					}
					p.reject(error);
				}
			} finally {
				draining = null;
			}
		})();
		return draining;
	};

	const enqueue = <T>(
		change: (tx: OutboxTx) => T,
		append?: string
	): Promise<T> => {
		const result = new Promise<T>((resolve, reject) => {
			pending.push({
				append,
				change,
				reject,
				resolve: resolve as (value: unknown) => void,
			});
		});
		drain();
		return result;
	};
	const transact = <T>(change: (tx: OutboxTx) => T): Promise<T> =>
		enqueue(change);
	/** A transaction that changes nothing: stores this tab's document (a heartbeat, a pending clear). */
	const nudge = async (): Promise<void> => {
		try {
			await transact(() => undefined);
		} catch {
			// The lock failed: the next transaction tries again.
		}
	};

	const all = (): readonly QueuedAct[] => {
		const acts = visibleOf(view);
		const storedKeys = new Set(acts.map(keyOf));
		return [...acts, ...unsaved.filter((a) => !storedKeys.has(keyOf(a)))];
	};

	return {
		get adopts() {
			return adopts;
		},
		all,
		append(act, prepare) {
			const k = keyOf(act);
			const barrier = barriers.at(-1);
			barrier?.keys.add(k);
			if (store === null || detached || barrier?.failed === true) {
				reported.add(k);
				onUnsaved?.(act);
			}
			try {
				prepare?.();
			} catch {
				// Its act is stored all the same.
			}
			unsaved = [...unsaved, without(act)];
			appending.add(k);
			writePending();
			// Again in the transaction that stores the act, under the store lock: another tab's
			// settlement may have released what it prepared while the append waited.
			return enqueue(() => {
				try {
					prepare?.();
				} catch {
					// Its act is stored all the same.
				}
			}, k);
		},
		awaitsClear: barred,
		claimable: (act) => claimableIn(view, act),
		clear({ from, target = 0, cleanup }) {
			const result = new Promise<number>((resolve, reject) => {
				const clearing = pendingClear ?? {
					cleanups: [],
					from,
					goal: 0,
					target,
					waiters: [],
				};
				// Acts built between two clears asked for at once are older than the second.
				clearing.from = Math.max(clearing.from, from);
				clearing.target = Math.max(clearing.target, target);
				if (cleanup) {
					clearing.cleanups.push(cleanup);
				}
				clearing.waiters.push({ reject, resolve });
				pendingClear = clearing;
			});
			view = load();
			nudge();
			return result;
		},
		clearGen: () => view.stored,
		get clearPending() {
			return pendingClear !== null && pendingClear.target === 0;
		},
		clearedGen: (stream) => view.doc.streams[stream]?.clearedGen ?? 0,
		detach(subjectId) {
			if (!detached) {
				const gen = load().stored;
				// No other tab can tell whether a clear dropped its acts (rule 6): they stay in this page's memory.
				try {
					store?.removeItem(ownPendingKey);
				} catch {
					// Blocked storage holds no pending key to remove.
				}
				pendingWritten = null;
				detached = true;
				adopts = false;
				const latest = barriers.at(-1);
				barriers.length = 0;
				// A clear asked for before this one is from before it: nothing it would store is kept.
				const clearing = pendingClear;
				pendingClear = null;
				for (const waiter of clearing?.waiters ?? []) {
					waiter.reject(new Error('epoch-failed'));
				}
				const kept = unsaved.filter((a) => latest?.keys.has(keyOf(a)));
				for (const act of unsaved) {
					if (!kept.includes(act)) {
						appending.delete(keyOf(act));
						onDrop?.(act, 'cleared');
					}
				}
				highestClear = gen;
				memory = JSON.stringify({ ...emptyDoc(), clearGen: gen, tab });
				unsaved = kept.map((a) =>
					subjectId === undefined
						? { ...a, clearGen: gen }
						: { ...a, clearGen: gen, subjectId }
				);
				for (const act of unsaved) {
					if (!reported.has(keyOf(act))) {
						reported.add(keyOf(act));
						onUnsaved?.(act);
					}
				}
			}
			view = load();
			return view.stored;
		},
		get detached() {
			return detached;
		},
		forget() {
			if (!detached) {
				return;
			}
			const w = load();
			for (const act of [...w.doc.acts, ...unsaved]) {
				appending.delete(keyOf(act));
				onDrop?.(act, 'cleared');
			}
			unsaved = [];
			memory = JSON.stringify({ ...emptyDoc(), clearGen: w.stored, tab });
			view = load();
		},
		gen: (stream) => view.doc.streams[stream]?.gen ?? 0,
		hold() {
			holds += 1;
			if (held === null) {
				let resolveHold: (() => void) | undefined;
				const until = new Promise<void>((resolve) => {
					resolveHold = resolve;
				});
				held = { release: () => resolveHold?.(), until };
			}
			const barrier = { failed: false, keys: new Set<string>() };
			barriers.push(barrier);
			const lift = () => {
				const index = barriers.indexOf(barrier);
				if (index !== -1) {
					barriers.splice(index, 1);
				}
			};
			let done = false;
			return {
				fail() {
					barrier.failed = true;
					for (const act of unsaved) {
						if (barrier.keys.has(keyOf(act)) && !reported.has(keyOf(act))) {
							reported.add(keyOf(act));
							onUnsaved?.(act);
						}
					}
				},
				release() {
					lift();
					if (done) {
						return;
					}
					done = true;
					holds -= 1;
					if (holds === 0 && held !== null) {
						const { release } = held;
						held = null;
						release();
					}
				},
				settle(clearGen) {
					if (!barriers.includes(barrier)) {
						return;
					}
					lift();
					unsaved = unsaved.map((a) =>
						barrier.keys.has(keyOf(a)) ? { ...a, clearGen } : a
					);
				},
			};
		},
		async idle() {
			await draining;
		},
		layout,
		markGen(stream, gen, person) {
			if (!detached || store === null) {
				return true;
			}
			try {
				const doc = parse(store.getItem(ownKey));
				const cleared = view.stored;
				if (doc.clearGen < cleared) {
					// Generations from before that clear are not its own (as `join` reads them).
					doc.clearGen = cleared;
					doc.streams = {};
				}
				const ledger = doc.streams[stream] ?? {
					exceptions: [],
					gen: 0,
					next: 1,
					settled: 0,
				};
				ledger.gen = Math.max(ledger.gen, gen);
				if (person) {
					ledger.personGen = Math.max(ledger.personGen ?? 0, gen);
				}
				doc.streams[stream] = ledger;
				doc.tab = tab;
				store.setItem(ownKey, JSON.stringify(doc));
				return true;
			} catch {
				return false;
			}
		},
		mirrored: () => all().filter(isMirrored),
		observeClear(gen) {
			highestClear = Math.max(highestClear, gen);
			view = load();
		},
		get onDrop() {
			return onDrop;
		},
		set onDrop(listener) {
			onDrop = listener;
		},
		get onUnsaved() {
			return onUnsaved;
		},
		set onUnsaved(listener) {
			onUnsaved = listener;
		},
		open: () => all().filter(isOpen),
		own: (act) => ownIn(view, act),
		personGen: (stream) => view.doc.streams[stream]?.personGen ?? 0,
		reload() {
			view = load();
		},
		replacement: (from) => resolveReplacement(view.doc.replacements, from),
		retire() {
			if (
				layout !== 'tab' ||
				detached ||
				pending.length > 0 ||
				unsaved.length > 0 ||
				pendingClear !== null
			) {
				return;
			}
			const own = parse(read(ownKey));
			const w = load();
			const needed = new Set(
				w.others.flatMap((o) => o.doc.acts.map((a) => a.origin ?? ''))
			);
			// Only a document of this clear or a later one survives a join.
			const carried = (pick: (d: OutboxDoc) => number) =>
				w.others.some(
					(o) => o.doc.clearGen >= own.clearGen && pick(o.doc) >= pick(own)
				);
			if (
				own.acts.length > 0 ||
				w.others.length === 0 ||
				Object.keys(own.origins ?? {}).some((origin) => needed.has(origin)) ||
				!carried((d) => d.clearGen) ||
				Object.keys(own.streams).some(
					(stream) =>
						!carried((d) => d.streams[stream]?.gen ?? 0) ||
						!carried((d) => d.streams[stream]?.personGen ?? 0)
				) ||
				Object.entries(own.replacements ?? {}).some(
					([from, entry]) =>
						!w.others.some(
							(o) =>
								o.doc.clearGen >= own.clearGen &&
								o.doc.replacements?.[from]?.to === entry.to
						)
				)
			) {
				return;
			}
			try {
				store?.removeItem(ownKey);
			} catch {
				// Left as it is: another tab reads it as stale and empty.
			}
		},
		settled: (stream, seq) => isSettled(view.doc.streams[stream], seq),
		storedGen(stream) {
			if (!detached || store === null) {
				return 0;
			}
			let gen = 0;
			for (const k of storeKeys(store)) {
				if (k.startsWith(prefix)) {
					try {
						const doc = parse(store.getItem(k));
						if (doc.clearGen >= view.stored) {
							gen = Math.max(gen, doc.streams[stream]?.gen ?? 0);
						}
					} catch {
						// Unreadable: it holds no generation.
					}
				}
			}
			return gen;
		},
		transact,
		unsaved: () => [...unsaved],
		update: (k, patch) => transact((tx) => tx.update(k, patch)),
		get writable() {
			return writable;
		},
	};
};

/**
 * Storage's outbox as any tab reads it, without a session: the shared
 * document, or every tab's document joined; tabs' pending keys are left
 * out. For tooling and tests.
 */
export const readOutbox = function readOutbox(
	store: KeyValueStore,
	key: string,
	layout: OutboxLayout
): { acts: QueuedAct[]; clearGen: number; gen: (stream: string) => number } {
	const keys = storeKeys(store).filter((k) => !k.startsWith(`${key}-pending:`));
	const reader = createOutbox({
		key,
		layout,
		store: {
			getItem: (k) => store.getItem(k),
			key: (i) => keys[i] ?? null,
			get length() {
				return keys.length;
			},
			removeItem: () => undefined,
			setItem: () => {
				throw new Error('read-only');
			},
		},
		tab: '\u0000reader',
	});
	return {
		acts: [...reader.all()],
		clearGen: reader.clearGen(),
		gen: (stream) => reader.gen(stream),
	};
};

/** Next retry delay: 1 s doubling to 1 h. */
export const backoffMs = (attempts: number): number =>
	Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** Math.max(0, attempts - 1));

const captureKey = (
	act: QueuedAct,
	sendAs: (act: QueuedAct) => string | null
): string =>
	JSON.stringify([
		act.shown.artifact,
		act.shown.policy,
		act.shown.territory,
		act.shown.age,
		act.shown.language,
		act.observed.revisions.device,
		act.observed.revisions['known-person'],
		act.observed.pending,
		[...act.observedSignals].sort(),
		act.subjectId,
		act.property,
		act.experiment ? [act.experiment.id, act.experiment.arm] : null,
		sendAs(act),
	]);

/** Room the wrapper leaves when the caller can't size the real request. */
const WRAPPER_ALLOWANCE = 2048;

const dependsOn = (act: QueuedAct, requestIds: ReadonlySet<string>): boolean =>
	act.command.expectedRevision.startsWith('pending:') &&
	requestIds.has(act.command.expectedRevision.slice('pending:'.length));

export interface BatchOptions {
	/** Acts this sender may send (backend-free acts never are). */
	sendable?: (act: QueuedAct) => boolean;
	/**
	 * Acts of the queue this sender orders against (its stream); default
	 * all. One it may not send waits for a sender that may, and every act
	 * behind it waits too.
	 */
	queued?: (act: QueuedAct) => boolean;
	/** UTF-8 bytes of the request a batch would make, wrapper and body included. */
	requestBytes?: (batch: readonly QueuedAct[]) => number;
	/** The identity a batch of this act carries; acts of different ones never share a batch. */
	sendAs?: (act: QueuedAct) => string | null;
	/**
	 * Acts left `sent` whose request this sender started: first sent already,
	 * they no longer hold their place. Default none.
	 */
	requested?: (act: QueuedAct) => boolean;
	/** Acts that go in a batch of their own. Default none. */
	alone?: (act: QueuedAct) => boolean;
}

/**
 * The head of the queue (§3.7 rule 2): the oldest queued act. A head waiting
 * on backoff blocks every act behind it, except that restrictive acts may
 * pass a waiting expanding act; an expanding act never passes an older one.
 * A head this sender may not send (another account's, rule 3) waits for a
 * sender that may, and every act behind it waits too (rule 6). An act left
 * `sent` whose request never started keeps its place the same way until it
 * is queued again. Returns the head's index, whether only restrictive acts
 * may follow, and until when the acts passed wait on backoff.
 */
const headOf = function headOf(
	queue: readonly QueuedAct[],
	now: number,
	sendable: (act: QueuedAct) => boolean
): {
	index: number;
	restrictiveOnly: boolean;
	passed: Set<string>;
	passUntil: number;
} | null {
	let passing = false;
	let passUntil = Number.POSITIVE_INFINITY;
	/** Request ids of the acts passed: an act expecting one of their revisions waits for it. */
	const passed = new Set<string>();
	for (const [index, act] of queue.entries()) {
		if (passing && !isRestrictive(act)) {
			passed.add(act.command.requestId);
			continue;
		}
		const eligible = sendable(act);
		if (eligible && act.nextAt <= now && !dependsOn(act, passed)) {
			return { index, passUntil, passed, restrictiveOnly: passing };
		}
		if (isRestrictive(act) || !eligible) {
			return null;
		}
		passing = true;
		if (act.nextAt > now) {
			passUntil = Math.min(passUntil, act.nextAt);
		}
		passed.add(act.command.requestId);
	}
	return null;
};

export interface PlannedBatch {
	/** Earliest sendable act still waiting on backoff when no batch is ready. */
	retryAt?: number;
	acts: QueuedAct[];
	/**
	 * When an expanding act the batch passed on backoff falls due: the batch
	 * may start its request only before then, or it would overtake an act
	 * that no longer waits (§3.7 rule 2). Infinite when it passed none.
	 */
	passUntil: number;
}

/**
 * The next batch (§3.6 rule 2): consecutive due acts from the head with the
 * same capture, up to 20 commands and a request of 32 KiB. A batch that
 * carries an envelope body holds acts of one envelope hash.
 */
export const planBatch = function planBatch(
	acts: readonly QueuedAct[],
	now: number,
	needsBody: (hash: string) => boolean,
	options: BatchOptions = {}
): PlannedBatch {
	const base = options.sendable ?? (() => true);
	const sendable = (act: QueuedAct) => act.status === 'queued' && base(act);
	const inQueue = options.queued ?? (() => true);
	const sendAs = options.sendAs ?? (() => null);
	const requested = options.requested ?? (() => false);
	const alone = options.alone ?? (() => false);
	const queue = acts.filter(
		(a) =>
			(a.status === 'queued' || (a.status === 'sent' && !requested(a))) &&
			inQueue(a)
	);
	const head = headOf(queue, now, sendable);
	const first = head === null ? undefined : queue[head.index];
	if (head === null || first === undefined) {
		let retryAt = Number.POSITIVE_INFINITY;
		for (const act of queue) {
			if (!sendable(act)) {
				break;
			}
			if (act.nextAt > now) {
				retryAt = Math.min(retryAt, act.nextAt);
			}
			if (isRestrictive(act)) {
				break;
			}
		}
		const empty: PlannedBatch = {
			acts: [],
			passUntil: Number.POSITIVE_INFINITY,
		};
		if (Number.isFinite(retryAt)) {
			empty.retryAt = retryAt;
		}
		return empty;
	}
	const size =
		options.requestBytes ??
		((batch: readonly QueuedAct[]) =>
			jsonBytes(batch.map((a) => a.command)) + WRAPPER_ALLOWANCE);
	const bodyOf = (act: QueuedAct): string | null =>
		act.envelopeHash !== null && needsBody(act.envelopeHash)
			? act.envelopeHash
			: null;
	const batch: QueuedAct[] = [first];
	const capture = captureKey(first, sendAs);
	let bodyHash = bodyOf(first);
	const joins = (act: QueuedAct): boolean => {
		const needs = bodyOf(act);
		return (
			batch.length < V3_BATCH_MAX_COMMANDS &&
			!alone(first) &&
			!alone(act) &&
			act.nextAt <= now &&
			sendable(act) &&
			(!head.restrictiveOnly || isRestrictive(act)) &&
			!dependsOn(act, head.passed) &&
			captureKey(act, sendAs) === capture &&
			(needs === null || bodyHash === null || needs === bodyHash) &&
			size([...batch, act]) <= V3_BATCH_MAX_BYTES
		);
	};
	for (const act of queue.slice(head.index + 1)) {
		if (!joins(act)) {
			break;
		}
		bodyHash ??= bodyOf(act);
		batch.push(act);
	}
	return { acts: batch, passUntil: head.passUntil };
};

export const nextBatch = (
	acts: readonly QueuedAct[],
	now: number,
	needsBody: (hash: string) => boolean,
	options: BatchOptions = {}
): QueuedAct[] => planBatch(acts, now, needsBody, options).acts;
