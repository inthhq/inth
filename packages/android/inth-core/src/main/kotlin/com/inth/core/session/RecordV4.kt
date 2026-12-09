package com.inth.core.session

import com.inth.core.InthInternalApi
import com.inth.core.policies.Act
import com.inth.core.policies.Activity
import com.inth.core.policies.ActorType
import com.inth.core.policies.GrantBy
import com.inth.core.policies.Observed
import com.inth.core.policies.Purpose
import com.inth.core.policies.ROOT_REVISION
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.Scope
import com.inth.core.policies.ScopeRevisions
import com.inth.core.policies.SessionState
import com.inth.core.policies.asReqInt
import com.inth.core.policies.asReqObject
import com.inth.core.policies.asReqString
import com.inth.core.policies.canonicalize
import com.inth.core.policies.compareCodeUnits
import com.inth.core.policies.decodeAct
import com.inth.core.policies.nullableString
import com.inth.core.policies.optArray
import com.inth.core.policies.optBoolean
import com.inth.core.policies.optInt
import com.inth.core.policies.optObject
import com.inth.core.policies.optString
import com.inth.core.policies.optStrings
import com.inth.core.policies.parseJsonObject
import com.inth.core.policies.reqBoolean
import com.inth.core.policies.reqInt
import com.inth.core.policies.reqObject
import com.inth.core.policies.reqString
import com.inth.core.policies.reqStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/** Storage keys used by the policy session over [com.inth.core.spi.KeyValueStore]. */
@InthInternalApi
public object SessionStoreKeys {
	public const val RECORD: String = "com.inth.session.record"
	public const val OUTBOX: String = "com.inth.session.outbox"
	public const val BODIES: String = "com.inth.session.bodies"
	public const val CACHED_INIT: String = "com.inth.session.init"
	/** The `country|region` [CACHED_INIT] was fetched for. */
	public const val CACHED_INIT_TERRITORY: String = "com.inth.session.init.territory"
	public const val EXPERIMENT: String = "com.inth.session.experiment"
}

public enum class StoredDecisionStatus(public val wire: String) {
	PENDING("pending"),
	EFFECTIVE("effective"),
	INEFFECTIVE("ineffective"),
	LEGACY("legacy");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }
		fun fromWire(value: String): StoredDecisionStatus? = byWire[value]
	}
}

public data class StoredDecision(
	val value: Boolean,
	val at: String,
	val requestId: String,
	val status: StoredDecisionStatus,
	val legacyUntil: String? = null,
	val receipt: String? = null,
)

public data class StoredSignal(
	val firstSeenAt: String,
	val optedBackInAt: String? = null,
	val absentSinceOptBackIn: Boolean? = null,
)

public data class StoredDelivery(
	val version: String,
	val at: String,
)

public data class StoredSubject(
	val subjectId: String? = null,
	val externalId: String? = null,
	val identityProvider: String? = null,
)

public data class StoredContext(
	val artifact: String,
	val policy: String,
	val release: String,
	val config: String,
	val issuedAt: String,
	val ageBounds: List<Int>,
)

public data class StoredHashes(
	val envelope: String? = null,
	val templateSet: String? = null,
)

public sealed class StoredLiftEntry {
	public abstract val requestId: String
	public abstract val at: Long

	public data class Active(
		override val requestId: String,
		override val at: Long,
		val scope: Scope,
		val actor: ActorType,
		val authority: String?,
		val observed: Observed,
		val resultingRevision: String? = null,
	) : StoredLiftEntry()

	public data class Cancelled(
		override val requestId: String,
		override val at: Long,
	) : StoredLiftEntry()
}

/**
 * Stored record v4 (`packages/sdk/core/src/session/record-v4.model.ts`).
 * Persisted in [SessionStoreKeys.RECORD] so choices, server state, deliveries,
 * hashes, lifts, and legacy-import status survive process restart.
 */
@InthInternalApi
public data class StoredStateV4(
	val v: Int = 4,
	val subject: StoredSubject? = null,
	val property: String? = null,
	val revision: String = ROOT_REVISION,
	val context: StoredContext? = null,
	val decisions: Map<String, StoredDecision> = emptyMap(),
	val server: V3State? = null,
	val deliveries: Map<String, StoredDelivery> = emptyMap(),
	val objectionRoutes: List<String> = emptyList(),
	val signals: Map<String, StoredSignal> = emptyMap(),
	val hashes: StoredHashes = StoredHashes(),
	val receipts: Map<String, String> = emptyMap(),
	val imported: List<Act> = emptyList(),
	val legacyImported: Boolean = false,
	val lifts: Map<String, StoredLiftEntry> = emptyMap(),
	val events: Map<String, String> = emptyMap(),
) {
	@Transient
	internal var serverDiscardedOnDecode: Boolean = false

	public fun encode(): String = canonicalize(encodeRecordV4(this))

	public companion object {
		public fun empty(): StoredStateV4 = StoredStateV4()

		public fun decode(raw: String?): StoredStateV4? = decodeRecordV4(raw)
	}
}

public fun decisionKey(
	target: String,
	purpose: Purpose,
	activity: Activity?,
	actor: GrantBy,
	scope: Scope,
): String = "$target|${purpose.wire}|${activity?.wire.orEmpty()}|${actor.wire}|${scope.wire}"

private fun purposesOf(policy: ResolvedPolicy, target: String): List<Purpose> {
	if (target.startsWith("purpose:")) {
		val p = Purpose.fromWireOrNull(target.removePrefix("purpose:"))
		return listOfNotNull(p)
	}
	val consent = LinkedHashSet<Purpose>()
	for (c in policy.constraints) {
		if (c.operation == target && c.requirement == Requirement.CONSENT && !c.separate) {
			consent.add(c.purpose)
		}
	}
	if (consent.isNotEmpty()) {
		return consent.sortedWith { a, b -> compareCodeUnits(a.wire, b.wire) }
	}
	return policy.operations.firstOrNull { it.key == target }?.purposes?.take(1).orEmpty()
}

internal fun decisionsFromState(
	state: SessionState,
	policy: ResolvedPolicy,
	pending: Set<String>,
	previous: Map<String, StoredDecision> = emptyMap(),
): Map<String, StoredDecision> {
	val out = LinkedHashMap<String, StoredDecision>()
	fun put(key: String, value: Boolean, at: String, requestId: String, legacy: Boolean) {
		val status = when {
			legacy -> StoredDecisionStatus.LEGACY
			requestId in pending -> StoredDecisionStatus.PENDING
			else -> StoredDecisionStatus.EFFECTIVE
		}
		val prev = previous[key]
		val receipt = if (prev != null && prev.requestId == requestId) prev.receipt else null
		out[key] = StoredDecision(
			value = value,
			at = at,
			requestId = requestId,
			status = status,
			receipt = receipt,
		)
	}
	for (g in state.grants) {
		val purposes = if (g.activity != null && g.purpose != null) listOf(g.purpose) else purposesOf(policy, g.target)
		for (q in purposes) {
			put(decisionKey(g.target, q, g.activity, g.by, g.scope), true, g.at, g.requestId, g.legacy == true)
		}
	}
	for (r in state.refusals) {
		val purposes = if (r.activity != null && r.purpose != null) listOf(r.purpose) else purposesOf(policy, r.target)
		for (q in purposes) {
			put(decisionKey(r.target, q, r.activity, GrantBy.SUBJECT, r.scope), false, r.at, r.requestId, false)
		}
	}
	return out
}

internal fun encodeAct(act: Act): JsonObject =
	buildJsonObject {
		put("action", act.action.wire)
		put("actor", encodeActorInfo(act.actor))
		act.adapters?.let { list ->
			put(
				"adapters",
				JsonArray(
					list.map { a ->
						buildJsonObject {
							put("kind", a.kind.wire)
							put("nativeInput", a.nativeInput?.let(::JsonPrimitive) ?: JsonNull)
							put("output", a.output)
							put("version", a.version)
						}
					},
				),
			)
		}
		put("expectedRevision", act.expectedRevision)
		act.idempotencyKey?.let { put("idempotencyKey", it) }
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
		act.observedSignals?.let { list ->
			put("observedSignals", JsonArray(list.map { JsonPrimitive(it.wire) }))
		}
		put("occurredAt", act.occurredAt)
		put("requestId", act.requestId)
		put("scope", act.scope.wire)
		act.source?.let { put("source", it.wire) }
		act.step?.let { put("step", it) }
		put(
			"target",
			when (val t = act.target) {
				is com.inth.core.policies.CommandTarget.Operations -> buildJsonObject {
					put("kind", "operations")
					put("operations", JsonArray(t.operations.map(::JsonPrimitive)))
				}
				is com.inth.core.policies.CommandTarget.Purposes -> buildJsonObject {
					put("kind", "purposes")
					put("purposes", JsonArray(t.purposes.map { JsonPrimitive(it.wire) }))
				}
				is com.inth.core.policies.CommandTarget.Separate -> buildJsonObject {
					put("activity", t.activity.wire)
					put("kind", "separate")
					put("operation", t.operation)
					put("purpose", t.purpose.wire)
				}
				is com.inth.core.policies.CommandTarget.Right -> buildJsonObject {
					put("kind", "right")
					put("right", t.right)
				}
				is com.inth.core.policies.CommandTarget.Notice -> buildJsonObject {
					put("kind", "notice")
					put("notice", t.notice)
					put("version", t.version)
				}
				is com.inth.core.policies.CommandTarget.Prompt -> buildJsonObject {
					put("kind", "prompt")
				}
				is com.inth.core.policies.CommandTarget.Signal -> buildJsonObject {
					put(
						"bindings",
						JsonArray(
							t.bindings.map { b ->
								buildJsonObject {
									put("activity", b.activity.wire)
									put("right", b.right)
								}
							},
						),
					)
					put("kind", "signal")
					put("signal", t.signal.wire)
				}
			},
		)
		put("verification", act.verification.wire)
	}

internal fun encodeRecordV4(record: StoredStateV4): JsonObject =
	buildJsonObject {
		put("v", 4)
		record.subject?.let { s ->
			put(
				"subject",
				buildJsonObject {
					s.subjectId?.let { put("subjectId", it) }
					s.externalId?.let { put("externalId", it) }
					s.identityProvider?.let { put("identityProvider", it) }
				},
			)
		}
		put("property", record.property?.let(::JsonPrimitive) ?: JsonNull)
		put("revision", record.revision)
		put(
			"context",
			record.context?.let { c ->
				buildJsonObject {
					put("ageBounds", JsonArray(c.ageBounds.map(::JsonPrimitive)))
					put("artifact", c.artifact)
					put("config", c.config)
					put("issuedAt", c.issuedAt)
					put("policy", c.policy)
					put("release", c.release)
				}
			} ?: JsonNull,
		)
		put(
			"decisions",
			buildJsonObject {
				for ((k, d) in record.decisions) {
					put(
						k,
						buildJsonObject {
							put("at", d.at)
							d.legacyUntil?.let { put("legacyUntil", it) }
							d.receipt?.let { put("receipt", it) }
							put("requestId", d.requestId)
							put("status", d.status.wire)
							put("value", d.value)
						},
					)
				}
			},
		)
		put("server", record.server?.let(::encodeV3State) ?: JsonNull)
		put(
			"deliveries",
			buildJsonObject {
				for ((k, d) in record.deliveries) {
					put(
						k,
						buildJsonObject {
							put("at", d.at)
							put("version", d.version)
						},
					)
				}
			},
		)
		if (record.objectionRoutes.isNotEmpty()) {
			put("objectionRoutes", JsonArray(record.objectionRoutes.map(::JsonPrimitive)))
		}
		put(
			"signals",
			buildJsonObject {
				for ((k, s) in record.signals) {
					put(
						k,
						buildJsonObject {
							s.absentSinceOptBackIn?.let { put("absentSinceOptBackIn", it) }
							put("firstSeenAt", s.firstSeenAt)
							s.optedBackInAt?.let { put("optedBackInAt", it) }
						},
					)
				}
			},
		)
		put(
			"hashes",
			buildJsonObject {
				put("envelope", record.hashes.envelope?.let(::JsonPrimitive) ?: JsonNull)
				put("templateSet", record.hashes.templateSet?.let(::JsonPrimitive) ?: JsonNull)
			},
		)
		if (record.receipts.isNotEmpty()) {
			put("receipts", buildJsonObject { for ((k, v) in record.receipts) put(k, v) })
		}
		if (record.imported.isNotEmpty()) {
			put("imported", JsonArray(record.imported.map(::encodeAct)))
		}
		if (record.legacyImported) {
			put("legacyImported", true)
		}
		if (record.lifts.isNotEmpty()) {
			put(
				"lifts",
				buildJsonObject {
					for ((k, l) in record.lifts) {
						put(
							k,
							when (l) {
								is StoredLiftEntry.Cancelled -> buildJsonObject {
									put("at", l.at)
									put("cancelled", true)
									put("requestId", l.requestId)
								}
								is StoredLiftEntry.Active -> buildJsonObject {
									put("actor", l.actor.wire)
									put("at", l.at)
									put("authority", l.authority?.let(::JsonPrimitive) ?: JsonNull)
									put(
										"observed",
										buildJsonObject {
											put("pending", JsonArray(l.observed.pending.map(::JsonPrimitive)))
											put(
												"revisions",
												buildJsonObject {
													put("device", l.observed.revisions.device)
													put("known-person", l.observed.revisions.knownPerson)
												},
											)
										},
									)
									put("requestId", l.requestId)
									l.resultingRevision?.let { put("resultingRevision", it) }
									put("scope", l.scope.wire)
								}
							},
						)
					}
				},
			)
		}
		if (record.events.isNotEmpty()) {
			put("events", buildJsonObject { for ((k, v) in record.events) put(k, v) })
		}
	}

private fun normalizeLegacyOperation(value: String): String =
	if (value == "purpose:measurement") "purpose:analytics" else value

private fun normalizeLegacyPurpose(value: String): String =
	if (value == "measurement") "analytics" else value

private fun normalizeLegacyDecisionKey(key: String): String {
	val parts = key.split('|')
	if (parts.size < 2) return key
	val target = normalizeLegacyOperation(parts[0])
	val purpose = normalizeLegacyPurpose(parts[1])
	if (target == parts[0] && purpose == parts[1]) return key
	return (listOf(target, purpose) + parts.drop(2)).joinToString("|")
}

private fun normalizeLegacyServerJson(server: JsonObject): JsonObject = buildJsonObject {
	for ((k, el) in server) {
		when {
			(k == "grants" || k == "refusals") && el is JsonArray -> put(
				k,
				buildJsonArray {
					for (item in el) {
						val row = item as? JsonObject
						if (row == null) {
							add(item)
						} else {
							add(buildJsonObject {
								for ((rk, rv) in row) {
									when {
										rk == "operation" && rv is JsonPrimitive && rv.isString ->
											put(rk, normalizeLegacyOperation(rv.content))
										rk == "purpose" && rv is JsonPrimitive && rv.isString ->
											put(rk, normalizeLegacyPurpose(rv.content))
										else -> put(rk, rv)
									}
								}
							})
						}
					}
				}
			)
			k == "objections" && el is JsonArray -> put(
				k,
				buildJsonArray {
					for (item in el) {
						val row = item as? JsonObject
						if (row == null) {
							add(item)
						} else {
							add(buildJsonObject {
								for ((rk, rv) in row) {
									if (rk == "target" && rv is JsonPrimitive && rv.isString) {
										put(rk, normalizeLegacyOperation(rv.content))
									} else {
										put(rk, rv)
									}
								}
							})
						}
					}
				}
			)
			k == "pendingLifts" -> if (!server.containsKey("pendingOptBackIns")) {
				put("pendingOptBackIns", el)
			}
			k == "signals" && el is JsonArray -> put(
				k,
				buildJsonArray {
					for (item in el) {
						val row = item as? JsonObject
						if (row == null) {
							add(item)
						} else {
							add(buildJsonObject {
								for ((rk, rv) in row) {
									when {
										rk == "liftedAt" -> if (!row.containsKey("optedBackInAt")) {
											put("optedBackInAt", rv)
										}
										rk == "liftedRevision" -> if (!row.containsKey("optedBackInRevision")) {
											put("optedBackInRevision", rv)
										}
										rk == "status" && rv is JsonPrimitive && rv.isString && rv.content == "lifted" ->
											put(rk, JsonPrimitive("opted-back-in"))
										else -> put(rk, rv)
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

private fun normalizeLegacyActJson(act: JsonObject): JsonObject = buildJsonObject {
	for ((k, el) in act) {
		when {
			k == "action" && el is JsonPrimitive && el.isString && el.content == "lift" ->
				put(k, JsonPrimitive("opt-back-in"))
			k == "target" && el is JsonPrimitive && el.isString ->
				put(k, normalizeLegacyOperation(el.content))
			k == "target" && el is JsonObject -> put(
				k,
				buildJsonObject {
					for ((tk, tv) in el) {
						when {
							tk == "operation" && tv is JsonPrimitive && tv.isString ->
								put(tk, normalizeLegacyOperation(tv.content))
							tk == "purpose" && tv is JsonPrimitive && tv.isString ->
								put(tk, normalizeLegacyPurpose(tv.content))
							tk == "purposes" && tv is JsonArray -> {
								val seen = LinkedHashSet<String>()
								put(
									tk,
									buildJsonArray {
										for (entry in tv) {
											if (entry is JsonPrimitive && entry.isString) {
												val mapped = normalizeLegacyPurpose(entry.content)
												if (seen.add(mapped)) add(JsonPrimitive(mapped))
											} else {
												add(entry)
											}
										}
									}
								)
							}
							else -> put(tk, tv)
						}
					}
				}
			)
			k == "purpose" && el is JsonPrimitive && el.isString ->
				put(k, normalizeLegacyPurpose(el.content))
			k == "operation" && el is JsonPrimitive && el.isString ->
				put(k, normalizeLegacyOperation(el.content))
			else -> put(k, el)
		}
	}
}

internal fun normalizeLegacyCachedInitJson(raw: String): String {
	val el = parseJsonObject(raw, "CachedInit")
	return canonicalize(normalizeLegacyInitElement(el, null))
}

private fun normalizeLegacyWordingOrControlId(s: String): String {
	if (s == "purpose:measurement") return "purpose:analytics"
	if (s == "control.purpose:measurement") return "control.purpose:analytics"
	if (s.startsWith("control.purpose:measurement.")) {
		return "control.purpose:analytics." + s.removePrefix("control.purpose:measurement.")
	}
	if (s.startsWith("control.op:")) {
		var out = s
		if (out.startsWith("control.op:purpose:measurement@")) {
			out = "control.op:purpose:analytics@" + out.removePrefix("control.op:purpose:measurement@")
		}
		if (out.endsWith("@measurement")) {
			return out.removeSuffix("@measurement") + "@analytics"
		}
		val dotIdx = out.indexOf("@measurement.")
		if (dotIdx >= 0) {
			return out.substring(0, dotIdx) + "@analytics." + out.substring(dotIdx + "@measurement.".length)
		}
		return out
	}
	if (s.startsWith("control.sep:")) {
		var out = s
		if (out.startsWith("control.sep:purpose:measurement#")) {
			out = "control.sep:purpose:analytics#" + out.removePrefix("control.sep:purpose:measurement#")
		}
		val hashIdx = out.indexOf("#measurement#")
		if (hashIdx >= 0) {
			out = out.substring(0, hashIdx) + "#analytics#" + out.substring(hashIdx + "#measurement#".length)
		}
		return out
	}
	return s
}

private fun normalizeLegacyInitElement(el: kotlinx.serialization.json.JsonElement, key: String?): kotlinx.serialization.json.JsonElement =
	when (el) {
		is JsonPrimitive -> {
			if (!el.isString) {
				el
			} else {
				val s = el.content
				val normalizedId = normalizeLegacyWordingOrControlId(s)
				val mapped = when {
					normalizedId != s -> normalizedId
					key == "purpose" && s == "measurement" -> "analytics"
					else -> s
				}
				if (mapped == s) el else JsonPrimitive(mapped)
			}
		}
		is JsonArray -> {
			val isPurposeList = key == "purposes" || key == "preselected" || key == "alsoServes"
			buildJsonArray {
				for (item in el) {
					if (isPurposeList && item is JsonPrimitive && item.isString && item.content == "measurement") {
						add(JsonPrimitive("analytics"))
					} else {
						add(normalizeLegacyInitElement(item, null))
					}
				}
			}
		}
		is JsonObject -> buildJsonObject {
			val seen = LinkedHashSet<String>()
			for ((k, v) in el) {
				val mappedKey = normalizeLegacyWordingOrControlId(k)
				if (mappedKey == k || !el.containsKey(mappedKey)) {
					if (seen.add(mappedKey)) {
						put(mappedKey, normalizeLegacyInitElement(v, mappedKey))
					}
				}
			}
		}
	}

internal fun decodeRecordV4(raw: String?): StoredStateV4? {
	if (raw.isNullOrBlank()) return null
	return try {
		val obj = parseJsonObject(raw, "StoredStateV4")
		val v = obj.optInt("v", "record") ?: return null
		if (v != 4) return null
		val revision = obj.optString("revision", "record") ?: return null
		val decisionsObj = obj.optObject("decisions", "record") ?: return null
		val decisions = LinkedHashMap<String, StoredDecision>(decisionsObj.size)
		for ((k, el) in decisionsObj) {
			val d = el.asReqObject("record.decisions.$k")
			val status = StoredDecisionStatus.fromWire(d.reqString("status", "record.decisions.$k")) ?: continue
			val normalizedKey = normalizeLegacyDecisionKey(k)
			if (normalizedKey == k || !decisions.containsKey(normalizedKey)) {
				decisions[normalizedKey] = StoredDecision(
					value = d.reqBoolean("value", "record.decisions.$k"),
					at = d.reqString("at", "record.decisions.$k"),
					requestId = d.reqString("requestId", "record.decisions.$k"),
					status = status,
					legacyUntil = d.optString("legacyUntil", "record.decisions.$k"),
					receipt = d.optString("receipt", "record.decisions.$k"),
				)
			}
		}
		val subject = obj.optObject("subject", "record")?.let { s ->
			StoredSubject(
				subjectId = s.optString("subjectId", "record.subject"),
				externalId = s.optString("externalId", "record.subject"),
				identityProvider = s.optString("identityProvider", "record.subject"),
			)
		}
		val context = obj.optObject("context", "record")?.let { c ->
			StoredContext(
				artifact = c.reqString("artifact", "record.context"),
				policy = c.reqString("policy", "record.context"),
				release = c.reqString("release", "record.context"),
				config = c.reqString("config", "record.context"),
				issuedAt = c.reqString("issuedAt", "record.context"),
				ageBounds = c.optArray("ageBounds", "record.context")?.mapIndexed { i, e -> e.asReqInt("record.context.ageBounds[$i]") }.orEmpty(),
			)
		}
		var serverDiscarded = false
		val server = obj.optObject("server", "record")?.let {
			try {
				decodeV3State(normalizeLegacyServerJson(it))
			} catch (_: Exception) {
				serverDiscarded = true
				null
			}
		}
		val deliveries = obj.optObject("deliveries", "record")?.let { dObj ->
			LinkedHashMap<String, StoredDelivery>(dObj.size).also { out ->
				for ((k, el) in dObj) {
					val o = el.asReqObject("record.deliveries.$k")
					out[k] = StoredDelivery(
						version = o.reqString("version", "record.deliveries.$k"),
						at = o.reqString("at", "record.deliveries.$k"),
					)
				}
			}
		}.orEmpty()
		val signals = obj.optObject("signals", "record")?.let { sObj ->
			LinkedHashMap<String, StoredSignal>(sObj.size).also { out ->
				for ((k, el) in sObj) {
					val o = el.asReqObject("record.signals.$k")
					out[k] = StoredSignal(
						firstSeenAt = o.reqString("firstSeenAt", "record.signals.$k"),
						optedBackInAt = o.optString("optedBackInAt", "record.signals.$k")
							?: o.optString("liftedAt", "record.signals.$k"),
						absentSinceOptBackIn = o.optBoolean("absentSinceOptBackIn", "record.signals.$k")
							?: o.optBoolean("absentSinceLift", "record.signals.$k"),
					)
				}
			}
		}.orEmpty()
		val hashes = obj.optObject("hashes", "record")?.let { hObj ->
			StoredHashes(
				envelope = hObj["envelope"]?.let { if (it is JsonNull) null else it.asReqString("record.hashes.envelope") },
				templateSet = hObj["templateSet"]?.let { if (it is JsonNull) null else it.asReqString("record.hashes.templateSet") },
			)
		} ?: StoredHashes()
		val receipts = obj.optObject("receipts", "record")?.let { rObj ->
			LinkedHashMap<String, String>(rObj.size).also { out ->
				for ((k, el) in rObj) out[k] = el.asReqString("record.receipts.$k")
			}
		}.orEmpty()
		val imported = obj.optArray("imported", "record")?.mapNotNull { el ->
			try {
				val act = decodeAct(normalizeLegacyActJson(el.asReqObject("record.imported")))
				act.copy(adapters = null)
			} catch (_: Exception) {
				null
			}
		}.orEmpty()
		val lifts = obj.optObject("lifts", "record")?.let { lObj ->
			LinkedHashMap<String, StoredLiftEntry>(lObj.size).also { out ->
				for ((k, el) in lObj) {
					val o = el.asReqObject("record.lifts.$k")
					val at = (o["at"] as? JsonPrimitive)?.longOrNull ?: continue
					val requestId = o.optString("requestId", "record.lifts.$k") ?: continue
					if (o.optBoolean("cancelled", "record.lifts.$k") == true) {
						out[k] = StoredLiftEntry.Cancelled(requestId = requestId, at = at)
					} else {
						val obsObj = o.optObject("observed", "record.lifts.$k") ?: continue
						val revObj = obsObj.optObject("revisions", "record.lifts.$k.observed") ?: continue
						val observed = Observed(
							revisions = ScopeRevisions(
								device = revObj.reqString("device", "record.lifts.$k.observed.revisions"),
								knownPerson = revObj.reqString("known-person", "record.lifts.$k.observed.revisions"),
							),
							pending = obsObj.reqStrings("pending", "record.lifts.$k.observed"),
						)
						out[k] = StoredLiftEntry.Active(
							requestId = requestId,
							at = at,
							scope = Scope.fromWire(o.reqString("scope", "record.lifts.$k")),
							actor = ActorType.fromWire(o.reqString("actor", "record.lifts.$k")),
							authority = o.nullableString("authority", "record.lifts.$k"),
							observed = observed,
							resultingRevision = o.optString("resultingRevision", "record.lifts.$k"),
						)
					}
				}
			}
		}.orEmpty()
		val events = obj.optObject("events", "record")?.let { eObj ->
			LinkedHashMap<String, String>(eObj.size).also { out ->
				for ((k, el) in eObj) out[k] = el.asReqString("record.events.$k")
			}
		}.orEmpty()
		StoredStateV4(
			v = 4,
			subject = subject,
			property = obj["property"]?.let { if (it is JsonNull) null else it.asReqString("record.property") },
			revision = revision,
			context = context,
			decisions = decisions,
			server = server,
			deliveries = deliveries,
			objectionRoutes = obj.optStrings("objectionRoutes", "record").orEmpty(),
			signals = signals,
			hashes = hashes,
			receipts = receipts,
			imported = imported,
			legacyImported = obj.optBoolean("legacyImported", "record") == true,
			lifts = lifts,
			events = events,
		).also { it.serverDiscardedOnDecode = serverDiscarded }
	} catch (_: Exception) {
		null
	}
}
