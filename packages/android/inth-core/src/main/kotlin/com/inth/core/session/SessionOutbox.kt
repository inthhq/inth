package com.inth.core.session

import com.inth.core.InthInternalApi
import com.inth.core.policies.Action
import com.inth.core.policies.Envelope
import com.inth.core.policies.Observed
import com.inth.core.policies.ScopeRevisions
import com.inth.core.policies.SignalKind
import com.inth.core.policies.asReqObject
import com.inth.core.policies.canonicalize
import com.inth.core.policies.compareCodeUnits
import com.inth.core.policies.decodeEnvelope
import com.inth.core.policies.encodeEnvelope
import com.inth.core.policies.nullableString
import com.inth.core.policies.optArray
import com.inth.core.policies.optBoolean
import com.inth.core.policies.optInt
import com.inth.core.policies.optString
import com.inth.core.policies.optStrings
import com.inth.core.policies.parseJsonObject
import com.inth.core.policies.reqInt
import com.inth.core.policies.reqObject
import com.inth.core.policies.reqString
import com.inth.core.policies.reqStrings
import com.inth.core.spi.KeyValueStore
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

public const val OUTBOX_MAX_ACTS: Int = 500
public const val OUTBOX_MAX_BYTES: Int = 512 * 1024
public const val EXPANDING_RETRY_WINDOW_MS: Long = 30L * 24L * 60L * 60L * 1000L
private const val BACKOFF_START_MS: Long = 1000L
private const val BACKOFF_MAX_MS: Long = 60L * 60L * 1000L
private const val WRAPPER_ALLOWANCE: Int = 2048

@InthInternalApi
public enum class QueuedActStatus(public val wire: String) {
	QUEUED("queued"),
	SENT("sent"),
	ACKNOWLEDGED("acknowledged"),
	REJECTED("rejected"),
	UNDELIVERED("undelivered");

	/**
	 * Whether an act in this status may move to [next]: queued acts are sent, or
	 * refused before they go (too large); a sent act is answered (acknowledged,
	 * rejected), gives up (undelivered) or goes back to the queue. A settled act stays
	 * settled. Staying in the same status, with other fields updated, is always allowed.
	 */
	public fun canMoveTo(next: QueuedActStatus): Boolean = next == this || next in movesOf(this)

	internal companion object {
		private val byWire = entries.associateBy { it.wire }
		fun fromWire(value: String): QueuedActStatus? = byWire[value]

		private fun movesOf(status: QueuedActStatus): Set<QueuedActStatus> = when (status) {
			QUEUED -> setOf(SENT, REJECTED, UNDELIVERED)
			SENT -> setOf(QUEUED, ACKNOWLEDGED, REJECTED, UNDELIVERED)
			ACKNOWLEDGED, REJECTED, UNDELIVERED -> emptySet()
		}
	}
}

@InthInternalApi
public data class QueuedActView(
	val artifact: String,
	val policy: String,
	val territory: String?,
	val age: String,
	val language: String,
)

@InthInternalApi
public data class QueuedAct(
	val v: Int = 2,
	val command: V3WireCommand,
	val digest: String,
	val observed: Observed,
	val shown: QueuedActView,
	val observedSignals: List<SignalKind>,
	val envelopeHash: String?,
	val noticeId: String? = null,
	val localOnly: Boolean = false,
	val subjectId: String,
	val property: String?,
	val account: String? = null,
	val experiment: V3CommandBatchExperiment? = null,
	val createdAt: Long,
	val attempts: Int = 0,
	val nextAt: Long = 0L,
	val status: QueuedActStatus = QueuedActStatus.QUEUED,
	val effective: Boolean? = null,
	val eventId: String? = null,
	val receipt: String? = null,
	val resultingRevision: String? = null,
	val code: String? = null,
	val answered: List<String>? = null,
)

internal fun isRestrictiveAction(action: Action): Boolean =
	when (action) {
		Action.REFUSE, Action.WITHDRAW, Action.OBJECT, Action.OPT_OUT, Action.LIMIT, Action.SIGNAL -> true
		else -> false
	}

internal fun isExpandingAction(action: Action): Boolean =
	action == Action.GRANT || action == Action.OPT_BACK_IN

public fun isRestrictive(act: QueuedAct): Boolean = isRestrictiveAction(act.command.action)

public fun isOpen(act: QueuedAct): Boolean =
	act.status == QueuedActStatus.QUEUED || act.status == QueuedActStatus.SENT

public fun isMirrored(act: QueuedAct): Boolean =
	isOpen(act) || (act.status == QueuedActStatus.REJECTED && isRestrictive(act))

/** Next retry delay: 1 s doubling to 1 h (`backoffMs`). */
public fun backoffMs(attempts: Int): Long {
	val exp = (attempts - 1).coerceIn(0, 30)
	val delay = BACKOFF_START_MS shl exp
	return minOf(BACKOFF_MAX_MS, delay)
}

internal fun jsonBytes(element: JsonObject): Int =
	canonicalize(element).toByteArray(Charsets.UTF_8).size

internal fun jsonBytes(elements: JsonArray): Int =
	canonicalize(elements).toByteArray(Charsets.UTF_8).size

private fun captureKey(act: QueuedAct, sendAs: (QueuedAct) -> String?): String =
	canonicalize(
		JsonArray(
			listOf(
				JsonPrimitive(act.shown.artifact),
				JsonPrimitive(act.shown.policy),
				act.shown.territory?.let(::JsonPrimitive) ?: JsonNull,
				JsonPrimitive(act.shown.age),
				JsonPrimitive(act.shown.language),
				JsonPrimitive(act.observed.revisions.device),
				JsonPrimitive(act.observed.revisions.knownPerson),
				JsonArray(act.observed.pending.map(::JsonPrimitive)),
				JsonArray(act.observedSignals.map { it.wire }.sortedWith(::compareCodeUnits).map(::JsonPrimitive)),
				JsonPrimitive(act.subjectId),
				act.property?.let(::JsonPrimitive) ?: JsonNull,
				act.experiment?.let { JsonArray(listOf(JsonPrimitive(it.id), JsonPrimitive(it.arm))) } ?: JsonNull,
				sendAs(act)?.let(::JsonPrimitive) ?: JsonNull,
			),
		),
	)

private fun dependsOn(act: QueuedAct, requestIds: Set<String>): Boolean =
	act.command.expectedRevision.startsWith("pending:") &&
		act.command.expectedRevision.removePrefix("pending:") in requestIds

internal data class PlannedBatch(
	val acts: List<QueuedAct>,
	val passUntil: Long,
)

private data class HeadResult(
	val index: Int,
	val restrictiveOnly: Boolean,
	val passed: Set<String>,
	val passUntil: Long,
)

private fun headOf(
	queue: List<QueuedAct>,
	nowMs: Long,
	sendable: (QueuedAct) -> Boolean,
): HeadResult? {
	var passing = false
	var passUntil = Long.MAX_VALUE
	val passed = HashSet<String>()
	for ((index, act) in queue.withIndex()) {
		if (passing && !isRestrictive(act)) {
			passed.add(act.command.requestId)
			continue
		}
		val eligible = sendable(act)
		if (eligible && act.nextAt <= nowMs && !dependsOn(act, passed)) {
			return HeadResult(index = index, restrictiveOnly = passing, passed = passed, passUntil = passUntil)
		}
		if (isRestrictive(act) || !eligible) {
			return null
		}
		passing = true
		if (act.nextAt > nowMs) {
			passUntil = minOf(passUntil, act.nextAt)
		}
		passed.add(act.command.requestId)
	}
	return null
}

/**
 * Selects the next batch of consecutive due acts from the queue head with the same
 * capture, up to [V3_BATCH_MAX_COMMANDS] and [V3_BATCH_MAX_BYTES], matching `outbox.ts`.
 */
internal fun planBatch(
	acts: List<QueuedAct>,
	nowMs: Long,
	needsBody: (String) -> Boolean,
	sendable: (QueuedAct) -> Boolean = { true },
	queued: (QueuedAct) -> Boolean = { true },
	requestBytes: ((List<QueuedAct>) -> Int)? = null,
	sendAs: (QueuedAct) -> String? = { null },
	alone: (QueuedAct) -> Boolean = { false },
): PlannedBatch {
	val isSendable: (QueuedAct) -> Boolean = { act -> act.status == QueuedActStatus.QUEUED && sendable(act) }
	val queue = acts.filter { a ->
		(a.status == QueuedActStatus.QUEUED || a.status == QueuedActStatus.SENT) && queued(a)
	}
	val head = headOf(queue, nowMs, isSendable) ?: return PlannedBatch(emptyList(), Long.MAX_VALUE)
	val first = queue[head.index]
	val sizeFn: (List<QueuedAct>) -> Int = requestBytes ?: { batch ->
		jsonBytes(JsonArray(batch.map { it.command.toJsonElement() })) + WRAPPER_ALLOWANCE
	}
	fun bodyOf(act: QueuedAct): String? =
		act.envelopeHash?.takeIf(needsBody)

	val batch = ArrayList<QueuedAct>()
	batch.add(first)
	val capture = captureKey(first, sendAs)
	var bodyHash = bodyOf(first)

	for (i in (head.index + 1) until queue.size) {
		val act = queue[i]
		val needs = bodyOf(act)
		val joins =
			batch.size < V3_BATCH_MAX_COMMANDS &&
				!alone(first) &&
				!alone(act) &&
				act.nextAt <= nowMs &&
				isSendable(act) &&
				(!head.restrictiveOnly || isRestrictive(act)) &&
				!dependsOn(act, head.passed) &&
				captureKey(act, sendAs) == capture &&
				(needs == null || bodyHash == null || needs == bodyHash) &&
				sizeFn(batch + act) <= V3_BATCH_MAX_BYTES
		if (!joins) break
		if (bodyHash == null) bodyHash = needs
		batch.add(act)
	}
	return PlannedBatch(acts = batch, passUntil = head.passUntil)
}

/**
 * Single-process persistent append-only outbox over [KeyValueStore].
 * Survives process kill and keeps envelope bodies for queued acts.
 */
@InthInternalApi
public class SessionOutbox(
	private val store: KeyValueStore?,
	private val outboxKey: String = SessionStoreKeys.OUTBOX,
	private val bodiesKey: String = SessionStoreKeys.BODIES,
	public var onDrop: ((QueuedAct, String) -> Unit)? = null,
) {
	/** Told of a status change the act's lifecycle does not allow, which [update] refused. */
	public var onRefusedMove: ((QueuedAct, QueuedActStatus) -> Unit)? = null

	private val lock = Any()
	private val writer = StoreWriter(store)
	private var acts: MutableList<QueuedAct> = ArrayList()
	private val bodies: MutableMap<String, Envelope> = LinkedHashMap()

	init {
		reload()
	}

	public fun all(): List<QueuedAct> = synchronized(lock) { acts.toList() }

	public fun open(): List<QueuedAct> = synchronized(lock) { acts.filter(::isOpen) }

	public fun mirrored(): List<QueuedAct> = synchronized(lock) { acts.filter(::isMirrored) }

	public fun find(idempotencyKey: String): QueuedAct? =
		synchronized(lock) { acts.firstOrNull { it.command.idempotencyKey == idempotencyKey } }

	public fun bodyOf(hash: String): Envelope? = synchronized(lock) { bodies[hash] }

	public fun putBody(hash: String, envelope: Envelope) {
		synchronized(lock) {
			bodies[hash] = envelope
			persistBodiesLocked()
		}
	}

	public fun releaseUnusedBodies(hashes: Iterable<String?>) {
		synchronized(lock) {
			val referenced = acts.mapNotNull { it.envelopeHash }.toHashSet()
			var changed = false
			for (h in hashes) {
				if (h != null && h !in referenced && bodies.remove(h) != null) {
					changed = true
				}
			}
			if (changed) persistBodiesLocked()
		}
	}

	public inner class OutboxTx internal constructor() {
		internal val releaseHashes: MutableList<String?> = ArrayList()
		internal var bodiesChanged: Boolean = false

		public fun all(): List<QueuedAct> = acts.toList()

		public fun update(idempotencyKey: String, transform: (QueuedAct) -> QueuedAct): Boolean {
			val idx = acts.indexOfFirst { it.command.idempotencyKey == idempotencyKey }
			if (idx < 0) return false
			return replaceLocked(idx, transform)
		}

		/** [SessionOutbox.move] inside this transaction. */
		public fun move(idempotencyKey: String, to: QueuedActStatus, transform: (QueuedAct) -> QueuedAct = { it }): Boolean =
			update(idempotencyKey) { transform(it).copy(status = to) }

		public fun append(act: QueuedAct, envelopeBody: Envelope? = null) {
			if (envelopeBody != null && act.envelopeHash != null) {
				bodies[act.envelopeHash] = envelopeBody
				bodiesChanged = true
			}
			if (acts.none { it.command.idempotencyKey == act.command.idempotencyKey }) {
				acts.add(act)
			}
		}

		public fun releaseUnusedBodies(hashes: Iterable<String?>) {
			releaseHashes.addAll(hashes)
		}
	}

	/**
	 * Build a whole choice under the queue lock so later drafts can refer to
	 * earlier request ids. Persist bodies first. The queue is the commit point:
	 * a failed choice may leave an unused body, never a replayable grant.
	 */
	internal fun commitChoice(block: (OutboxTx) -> Unit): Boolean = synchronized(lock) {
		val previous = acts.toMutableList()
		val oldBodies = LinkedHashMap(bodies)
		val tx = OutboxTx()
		block(tx)
		val added = acts.drop(previous.size)
		val dropped = ArrayList<QueuedAct>()
		enforceBoundsLocked(dropped)
		val saved = added.none { it in dropped } &&
			(!tx.bodiesChanged || persistBodiesLocked(requireDurable = true)) &&
			persistOutboxLocked(requireDurable = true)
		if (saved) {
			for (act in dropped) onDrop?.invoke(act, "outbox-overflow")
		} else {
			// A withdrawal must take effect locally even if the disk is full.
			acts = previous
			acts.addAll(added.filter(::isRestrictive))
			val retained = acts.mapNotNull { it.envelopeHash }.toSet()
			bodies.keys.retainAll(oldBodies.keys + retained)
			bodies.putAll(oldBodies)
		}
		saved
	}

	/** Applies all mutations under the outbox lock and commits them in a single outbox write. */
	public fun <T> transact(block: (OutboxTx) -> T): T =
		synchronized(lock) {
			val tx = OutboxTx()
			val result = block(tx)
			if (tx.bodiesChanged) {
				persistBodiesLocked()
			}
			enforceBoundsLocked()
			val persisted = persistOutboxLocked()
			if (persisted && tx.releaseHashes.isNotEmpty()) {
				val referenced = acts.mapNotNull { it.envelopeHash }.toHashSet()
				var released = false
				for (h in tx.releaseHashes) {
					if (h != null && h !in referenced && bodies.remove(h) != null) {
						released = true
					}
				}
				if (released) persistBodiesLocked()
			}
			result
		}

	/** Appends [act] (and optional [envelopeBody]), enforces bounds, and persists durably. */
	public fun append(act: QueuedAct, envelopeBody: Envelope? = null): Boolean =
		synchronized(lock) {
			if (envelopeBody != null && act.envelopeHash != null) {
				bodies[act.envelopeHash] = envelopeBody
				persistBodiesLocked()
			}
			if (acts.none { it.command.idempotencyKey == act.command.idempotencyKey }) {
				acts.add(act)
			}
			enforceBoundsLocked()
			persistOutboxLocked()
		}

	/**
	 * Replaces the act [idempotencyKey] with [transform] of it. A transform that changes
	 * its status must be a move its lifecycle allows ([QueuedActStatus.canMoveTo]); any
	 * other is refused, the act stays as it was, and this returns false.
	 */
	public fun update(idempotencyKey: String, transform: (QueuedAct) -> QueuedAct): Boolean =
		synchronized(lock) {
			val idx = acts.indexOfFirst { it.command.idempotencyKey == idempotencyKey }
			if (idx < 0) return@synchronized false
			replaceLocked(idx, transform) && persistOutboxLocked()
		}

	/** Moves the act [idempotencyKey] to [to], with [transform]'s other changes, if its lifecycle allows it. */
	public fun move(idempotencyKey: String, to: QueuedActStatus, transform: (QueuedAct) -> QueuedAct = { it }): Boolean =
		update(idempotencyKey) { transform(it).copy(status = to) }

	private fun replaceLocked(idx: Int, transform: (QueuedAct) -> QueuedAct): Boolean {
		val current = acts[idx]
		val next = transform(current)
		if (!current.status.canMoveTo(next.status)) {
			onRefusedMove?.invoke(current, next.status)
			return false
		}
		acts[idx] = next
		return true
	}

	public fun remove(idempotencyKey: String): Boolean =
		synchronized(lock) {
			val removed = acts.removeAll { it.command.idempotencyKey == idempotencyKey }
			if (removed) persistOutboxLocked() else true
		}

	/** Removes settled acts that are no longer open and no longer mirrored. */
	public fun prune(keep: (QueuedAct) -> Boolean = { isMirrored(it) }): Boolean =
		synchronized(lock) {
			val before = acts.size
			acts.retainAll(keep)
			val ok = if (acts.size != before) persistOutboxLocked() else true
			releaseUnusedBodies(bodies.keys.toList())
			ok
		}

	/** Resets any act left `SENT` (e.g. after process kill mid-flight) back to `QUEUED`. */
	public fun reclaimSent(): Boolean =
		synchronized(lock) {
			var changed = false
			for (i in acts.indices) {
				if (acts[i].status == QueuedActStatus.SENT) {
					acts[i] = acts[i].copy(status = QueuedActStatus.QUEUED)
					changed = true
				}
			}
			if (changed) persistOutboxLocked() else true
		}

	public fun clear(): Boolean =
		synchronized(lock) {
			acts.clear()
			bodies.clear()
			if (store == null) return@synchronized true
			val ok1 = writeStore(outboxKey, null)
			val ok2 = writeStore(bodiesKey, null)
			ok1 && ok2
		}

	/** Writes the acts and bodies held now, as after a write that storage refused. True when both are stored. */
	public fun persist(): Boolean =
		synchronized(lock) {
			val ok1 = persistOutboxLocked()
			val ok2 = persistBodiesLocked()
			ok1 && ok2
		}

	public fun reload() {
		synchronized(lock) {
			acts.clear()
			bodies.clear()
			val rawOutbox = readStore(outboxKey)
			if (!rawOutbox.isNullOrBlank()) {
				acts.addAll(decodeOutboxDoc(rawOutbox))
			}
			val rawBodies = readStore(bodiesKey)
			if (!rawBodies.isNullOrBlank()) {
				bodies.putAll(decodeBodiesDoc(rawBodies))
			}
		}
	}

	private fun enforceBoundsLocked(deferredDrops: MutableList<QueuedAct>? = null) {
		fun tooBig(): Boolean =
			acts.size > OUTBOX_MAX_ACTS || jsonBytes(JsonArray(acts.map(::encodeQueuedAct))) > OUTBOX_MAX_BYTES
		while (tooBig()) {
			val idx = acts.indexOfFirst { !isRestrictive(it) }
			if (idx < 0) break
			val dropped = acts.removeAt(idx)
			if (deferredDrops == null) onDrop?.invoke(dropped, "outbox-overflow") else deferredDrops.add(dropped)
		}
	}

	private fun persistOutboxLocked(requireDurable: Boolean = false): Boolean {
		if (store == null) return true
		val encoded = canonicalize(
			buildJsonObject {
				put("v", 3)
				put("acts", JsonArray(acts.map(::encodeQueuedAct)))
			},
		)
		return writer.write(outboxKey, encoded, requireDurable)
	}

	private fun persistBodiesLocked(requireDurable: Boolean = false): Boolean {
		if (store == null) return true
		if (bodies.isEmpty()) return writeStore(bodiesKey, null)
		val encoded = canonicalize(
			buildJsonObject {
				for ((hash, env) in bodies) put(hash, encodeEnvelope(env))
			},
		)
		return writer.write(bodiesKey, encoded, requireDurable)
	}

	private fun readStore(key: String): String? =
		try {
			store?.read(key)
		} catch (_: Exception) {
			null
		}

	private fun writeStore(key: String, value: String?): Boolean = writer.write(key, value)
}

internal fun encodeQueuedAct(act: QueuedAct): JsonObject =
	buildJsonObject {
		act.account?.let { put("account", it) }
		act.answered?.let { put("answered", JsonArray(it.map(::JsonPrimitive))) }
		put("attempts", act.attempts)
		act.code?.let { put("code", it) }
		put("command", act.command.toJsonElement())
		put("createdAt", act.createdAt)
		put("digest", act.digest)
		act.effective?.let { put("effective", it) }
		put("envelopeHash", act.envelopeHash?.let(::JsonPrimitive) ?: JsonNull)
		act.eventId?.let { put("eventId", it) }
		act.experiment?.let { put("experiment", it.toJsonElement()) }
		if (act.localOnly) put("localOnly", true)
		put("nextAt", act.nextAt)
		act.noticeId?.let { put("noticeId", it) }
		put(
			"observed",
			buildJsonObject {
				put("pending", JsonArray(act.observed.pending.map(::JsonPrimitive)))
				put(
					"revisions",
					buildJsonObject {
						put("device", act.observed.revisions.device)
						put("known-person", act.observed.revisions.knownPerson)
					},
				)
			},
		)
		put("observedSignals", JsonArray(act.observedSignals.map { JsonPrimitive(it.wire) }))
		put("property", act.property?.let(::JsonPrimitive) ?: JsonNull)
		act.receipt?.let { put("receipt", it) }
		act.resultingRevision?.let { put("resultingRevision", it) }
		put(
			"shown",
			buildJsonObject {
				put("age", act.shown.age)
				put("artifact", act.shown.artifact)
				put("language", act.shown.language)
				put("policy", act.shown.policy)
				put("territory", act.shown.territory?.let(::JsonPrimitive) ?: JsonNull)
			},
		)
		put("status", act.status.wire)
		put("subjectId", act.subjectId)
		put("v", 2)
	}

private fun normalizeLegacyCommandJson(cmd: JsonObject): JsonObject = buildJsonObject {
	for ((k, el) in cmd) {
		when {
			k == "action" && el is JsonPrimitive && el.isString && el.content == "lift" ->
				put(k, "opt-back-in")
			k == "kind" && el is JsonPrimitive && el.isString && el.content == "opt_out.lifted" ->
				put(k, "opt_out.opted_back_in")
			k == "target" && el is JsonPrimitive && el.isString && el.content == "purpose:measurement" ->
				put(k, "purpose:analytics")
			k == "decisions" && el is JsonArray -> put(
				k,
				buildJsonArray {
					for (item in el) {
						val d = item as? JsonObject
						if (d == null) {
							add(item)
						} else {
							add(buildJsonObject {
								for ((dk, dv) in d) {
									when {
										dk == "operation" && dv is JsonPrimitive && dv.isString && dv.content == "purpose:measurement" ->
											put(dk, "purpose:analytics")
										dk == "purpose" && dv is JsonPrimitive && dv.isString && dv.content == "measurement" ->
											put(dk, "analytics")
										else -> put(dk, dv)
									}
								}
							})
						}
					}
				}
			)
			else -> put(k, el)
		}
	}
}

internal fun decodeQueuedAct(obj: JsonObject): QueuedAct? {
	return try {
		val ctx = "queuedAct"
		if (obj.reqInt("v", ctx) != 2) return null
		val cmd = V3WireCommand.decode(normalizeLegacyCommandJson(obj.reqObject("command", ctx)))
		val obsObj = obj.reqObject("observed", ctx)
		val revObj = obsObj.reqObject("revisions", "$ctx.observed")
		val observed = Observed(
			revisions = ScopeRevisions(
				device = revObj.reqString("device", "$ctx.observed.revisions"),
				knownPerson = revObj.reqString("known-person", "$ctx.observed.revisions"),
			),
			pending = obsObj.reqStrings("pending", "$ctx.observed"),
		)
		val shownObj = obj.reqObject("shown", ctx)
		val shown = QueuedActView(
			artifact = shownObj.reqString("artifact", "$ctx.shown"),
			policy = shownObj.reqString("policy", "$ctx.shown"),
			territory = shownObj.nullableString("territory", "$ctx.shown"),
			age = shownObj.reqString("age", "$ctx.shown"),
			language = shownObj.reqString("language", "$ctx.shown"),
		)
		val status = QueuedActStatus.fromWire(obj.reqString("status", ctx)) ?: return null
		val createdAt = (obj["createdAt"] as? JsonPrimitive)?.longOrNull ?: 0L
		val nextAt = (obj["nextAt"] as? JsonPrimitive)?.longOrNull ?: 0L
		val experiment = obj["experiment"]?.let { el ->
			if (el is JsonNull) return null
			val expObj = el as? JsonObject ?: return null
			val id = (expObj["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
			val arm = (expObj["arm"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
			val ref = V3CommandBatchExperiment(id = id, arm = arm)
			if (!isValidExperimentRef(ref)) return null
			ref
		}
		QueuedAct(
			v = 2,
			command = cmd,
			digest = obj.reqString("digest", ctx),
			observed = observed,
			shown = shown,
			observedSignals = obj.reqStrings("observedSignals", ctx).map(SignalKind::fromWire),
			envelopeHash = obj["envelopeHash"]?.let { if (it is JsonNull) null else (it as? JsonPrimitive)?.content },
			noticeId = obj.optString("noticeId", ctx),
			localOnly = obj.optBoolean("localOnly", ctx) == true,
			subjectId = obj.reqString("subjectId", ctx),
			property = obj["property"]?.let { if (it is JsonNull) null else (it as? JsonPrimitive)?.content },
			account = obj["account"]?.let { if (it is JsonNull) null else (it as? JsonPrimitive)?.content },
			experiment = experiment,
			createdAt = createdAt,
			attempts = obj.optInt("attempts", ctx) ?: 0,
			nextAt = nextAt,
			status = status,
			effective = obj.optBoolean("effective", ctx),
			eventId = obj.optString("eventId", ctx),
			receipt = obj["receipt"]?.let { if (it is JsonNull) null else (it as? JsonPrimitive)?.content },
			resultingRevision = obj.optString("resultingRevision", ctx),
			code = obj.optString("code", ctx),
			answered = obj.optStrings("answered", ctx),
		)
	} catch (_: Exception) {
		null
	}
}

private fun decodeOutboxDoc(raw: String): List<QueuedAct> {
	return try {
		val obj = parseJsonObject(raw, "outboxDoc")
		if (obj.optInt("v", "outboxDoc") != 3) return emptyList()
		val seen = HashSet<String>()
		obj.optArray("acts", "outboxDoc").orEmpty().mapNotNull { el ->
			val act = (el as? JsonObject)?.let(::decodeQueuedAct) ?: return@mapNotNull null
			if (seen.add(act.command.idempotencyKey)) act else null
		}
	} catch (_: Exception) {
		emptyList()
	}
}

private fun decodeBodiesDoc(raw: String): Map<String, Envelope> =
	try {
		val obj = parseJsonObject(raw, "bodiesDoc")
		val out = LinkedHashMap<String, Envelope>(obj.size)
		for ((hash, el) in obj) {
			try {
				out[hash] = decodeEnvelope(el.asReqObject("bodies.$hash"))
			} catch (_: Exception) {
				// Ignore corrupt body
			}
		}
		out
	} catch (_: Exception) {
		emptyMap()
	}
