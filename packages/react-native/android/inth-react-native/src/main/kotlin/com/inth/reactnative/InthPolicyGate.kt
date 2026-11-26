package com.inth.reactnative

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

private fun JsonObject.field(key: String): JsonElement =
	this[key] ?: throw IllegalArgumentException("missing $key")

private fun JsonObject.obj(key: String): JsonObject =
	field(key) as? JsonObject ?: throw IllegalArgumentException("$key is not an object")

private fun JsonObject.list(key: String): List<JsonObject> =
	(field(key) as? JsonArray)?.map { it as? JsonObject ?: throw IllegalArgumentException("$key holds a non-object") }
		?: throw IllegalArgumentException("$key is not an array")

private fun JsonObject.stringOrNull(key: String): String? =
	when (val value = this[key]) {
		null, JsonNull -> null
		is JsonPrimitive -> if (value.isString) value.content else throw IllegalArgumentException("$key is not a string")
		else -> throw IllegalArgumentException("$key is not a string")
	}

private fun JsonObject.string(key: String): String = stringOrNull(key) ?: throw IllegalArgumentException("missing $key")

private fun JsonObject.stringsOrNull(key: String): List<String>? =
	when (val value = this[key]) {
		null, JsonNull -> null
		is JsonArray ->
			value.map {
				(it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content
					?: throw IllegalArgumentException("$key holds a non-string")
			}
		else -> throw IllegalArgumentException("$key is not an array")
	}

private fun JsonObject.strings(key: String): List<String> = stringsOrNull(key) ?: throw IllegalArgumentException("missing $key")

private fun JsonObject.booleanField(key: String): Boolean? =
	when (val value = this[key]) {
		null, JsonNull -> null
		is JsonPrimitive -> value.booleanOrNull ?: throw IllegalArgumentException("$key is not a boolean")
		else -> throw IllegalArgumentException("$key is not a boolean")
	}

private fun JsonObject.int(key: String): Int =
	(field(key) as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull ?: throw IllegalArgumentException("$key is not an integer")

/**
 * The part of a contract-2 `ClientPolicy` (`ResolvedPolicy` without `explain`) that
 * `gate` reads. Field names are the engine's; everything else in the JSON is ignored.
 */
class InthGatePolicy(
	val hash: String,
	val operations: List<Operation>,
	val constraints: List<Constraint>,
	val rights: List<Right>,
	val signals: List<SignalBinding>,
	val notices: List<Notice>,
	val duties: Duties,
) {
	data class Operation(
		val key: String,
		val purposes: List<String>,
		val synthetic: Boolean,
		val requires: List<String>?,
	)

	data class Constraint(
		val operation: String,
		val purpose: String,
		val activity: String,
		val requirement: String,
		val grantBy: String,
		val separate: Boolean,
		val pack: String,
		val sources: List<String>,
	)

	data class RightTarget(
		val operation: String,
		val purpose: String,
		val activity: String,
	)

	data class Right(
		val id: String,
		val activities: List<String>,
		val targets: List<RightTarget>,
	)

	data class SignalBinding(
		val activity: String,
		val right: String,
	)

	data class Notice(
		val id: String,
		val version: String,
		val placement: String,
		val scope: String,
		val operations: List<String>,
	)

	data class Duties(
		val vendors: String?,
		val consentMax: List<String>?,
		val noticeRepeat: List<String>?,
		val invalidateGrantsBefore: Map<String, String>?,
		val noticeAtCollection: Boolean?,
	)

	internal enum class Granularity { PURPOSE, OPERATION }

	internal val operationsByKey: Map<String, Operation> = operations.associateBy { it.key }
	internal val constraintsByOperation: Map<String, List<Constraint>> = constraints.groupBy { it.operation }
	internal val granularity: Map<String, Granularity> =
		LinkedHashMap<String, Granularity>().also { map ->
			for (operation in operations) {
				for (purpose in operation.purposes) {
					if (purpose !in map) map[purpose] = purposeGranularity(purpose)
				}
			}
		}

	/**
	 * Consent per operation when vendors = choice or the purpose mixes requirements
	 * across its site operations; else per purpose (spec §3). A site with no declared
	 * services for the purpose has only `purpose:<q>` operations, which stay per purpose.
	 */
	private fun purposeGranularity(purpose: String): Granularity {
		val siteOps =
			operations.filter {
				!it.synthetic && !it.key.startsWith("purpose:") && purpose in it.purposes
			}
		if (siteOps.isEmpty()) return Granularity.PURPOSE
		if (duties.vendors == "choice") return Granularity.OPERATION
		val signatures = HashSet<String>()
		for (operation in siteOps) {
			val requirements = (constraintsByOperation[operation.key] ?: emptyList())
				.filter { it.purpose == purpose }
				.map { it.requirement }
			signatures += requirements.toSortedSet().joinToString(",")
		}
		return if (signatures.size > 1) Granularity.OPERATION else Granularity.PURPOSE
	}

	companion object {
		fun fromJson(json: JsonObject): InthGatePolicy {
			val duties = json.obj("duties")
			return InthGatePolicy(
				hash = json.string("hash"),
				operations = json.list("operations").map {
					Operation(
						key = it.string("key"),
						purposes = it.strings("purposes"),
						synthetic = it.booleanField("synthetic") ?: throw IllegalArgumentException("missing synthetic"),
						requires = it.stringsOrNull("requires"),
					)
				},
				constraints = json.list("constraints").map(::constraint),
				rights = json.list("rights").map { right ->
					Right(
						right.string("id"),
						right.strings("activities"),
						right.list("targets").map { RightTarget(it.string("operation"), it.string("purpose"), it.string("activity")) },
					)
				},
				signals = json.list("signals").map { SignalBinding(it.string("activity"), it.string("right")) },
				notices = json.list("notices").map {
					Notice(it.string("id"), it.string("version"), it.string("placement"), it.string("scope"), it.strings("operations"))
				},
				duties = Duties(
					vendors = duties.stringOrNull("vendors"),
					consentMax = duties.stringsOrNull("consentMax"),
					noticeRepeat = duties.stringsOrNull("noticeRepeat"),
					invalidateGrantsBefore = (duties["invalidateGrantsBefore"] as? JsonObject)?.let { before ->
						before.keys.associateWith { before.string(it) }
					},
					noticeAtCollection = duties.booleanField("noticeAtCollection"),
				),
			)
		}

		private fun constraint(json: JsonObject) =
			Constraint(
				operation = json.string("operation"),
				purpose = json.string("purpose"),
				activity = json.string("activity"),
				requirement = json.string("requirement"),
				grantBy = json.string("grantBy"),
				separate = json.booleanField("separate") ?: throw IllegalArgumentException("missing separate"),
				pack = json.string("pack"),
				sources = json.strings("sources"),
			)
	}
}

/** The part of the engine's `SessionState` that `gate` reads. */
class InthGateState(
	val grants: List<Grant>,
	val refusals: List<Refusal>,
	val rights: List<RightRestriction>,
	val objections: List<Objection>,
	val signals: List<Signal>,
) {
	data class Grant(
		val target: String,
		val purpose: String?,
		val activity: String?,
		val by: String,
		val at: String,
		val seq: Int,
	)

	data class Refusal(
		val target: String,
		val purpose: String?,
		val activity: String?,
		val seq: Int,
		val migrated: Boolean?,
	)

	data class RightRestriction(
		val right: String,
		val scope: String,
	)

	data class Objection(
		val operation: String,
	)

	data class Signal(
		val activity: String,
		val right: String,
		val liftedAt: String?,
	)

	companion object {
		fun fromJson(json: JsonObject) =
			InthGateState(
				grants = json.list("grants").map {
					Grant(it.string("target"), it.stringOrNull("purpose"), it.stringOrNull("activity"), it.string("by"), it.string("at"), it.int("seq"))
				},
				refusals = json.list("refusals").map {
					Refusal(it.string("target"), it.stringOrNull("purpose"), it.stringOrNull("activity"), it.int("seq"), it.booleanField("migrated"))
				},
				rights = json.list("rights").map { RightRestriction(it.string("right"), it.string("scope")) },
				objections = json.list("objections").map { Objection(it.string("operation")) },
				signals = json.list("signals").map { Signal(it.string("activity"), it.string("right"), it.stringOrNull("liftedAt")) },
			)
	}
}

/** Delivery instant per notice version, and the operations whose objection route was delivered. */
data class InthGateDeliveries(
	val notices: Map<String, String>,
	val objectionRoutes: List<String>,
) {
	companion object {
		fun fromJson(json: JsonObject): InthGateDeliveries {
			val notices = json.obj("notices")
			return InthGateDeliveries(notices.keys.associateWith { notices.string(it) }, json.strings("objectionRoutes"))
		}
	}
}

/**
 * Why an operation is closed. The engine's `GateReason`, one subclass per `kind`, plus the
 * session's `policy-pending`, which `gate` never gives.
 */
sealed class InthGateReason(
	val kind: String,
) {
	data class RightExercised(val right: String, val scope: String) : InthGateReason("right-exercised")

	data class SignalActive(val activity: String, val right: String) : InthGateReason("signal-active")

	data class NoticeUndelivered(val notice: String) : InthGateReason("notice-undelivered")

	data class ObjectionRouteUndelivered(val operation: String) : InthGateReason("objection-route-undelivered")

	data class Objected(val operation: String) : InthGateReason("objected")

	data class MigratedDenial(val operation: String) : InthGateReason("migrated-denial")

	data class NoGrant(val purpose: String, val grantBy: String, val activity: String?) : InthGateReason("no-grant")

	data class GrantExpired(val purpose: String, val deadline: String) : InthGateReason("grant-expired")

	data class GrantInvalidated(val purpose: String, val before: String) : InthGateReason("grant-invalidated")

	data class Prohibited(val constraint: InthGatePolicy.Constraint) : InthGateReason("prohibited")

	data class UnknownOperation(val operation: String) : InthGateReason("unknown-operation")

	data class UnsupportedSemantics(val semantics: String) : InthGateReason("unsupported-semantics")

	/** The session holds the gate closed while its policy is read again (an age change) or failed to load. */
	object PolicyPending : InthGateReason("policy-pending")

	/** The reason as the engine writes it. */
	fun toJson(): JsonObject =
		buildJsonObject {
			put("kind", kind)
			when (val reason = this@InthGateReason) {
				is RightExercised -> {
					put("right", reason.right)
					put("scope", reason.scope)
				}
				is SignalActive -> {
					put("signal", "gpc")
					put("activity", reason.activity)
					put("right", reason.right)
				}
				is NoticeUndelivered -> put("notice", reason.notice)
				is ObjectionRouteUndelivered -> put("operation", reason.operation)
				is Objected -> put("operation", reason.operation)
				is MigratedDenial -> put("operation", reason.operation)
				is UnknownOperation -> put("operation", reason.operation)
				is NoGrant -> {
					put("purpose", reason.purpose)
					put("grantBy", reason.grantBy)
					reason.activity?.let { put("activity", it) }
				}
				is GrantExpired -> {
					put("purpose", reason.purpose)
					put("deadline", reason.deadline)
				}
				is GrantInvalidated -> {
					put("purpose", reason.purpose)
					put("before", reason.before)
				}
				is Prohibited -> {
					val c = reason.constraint
					put(
						"constraint",
						buildJsonObject {
							put("operation", c.operation)
							put("purpose", c.purpose)
							put("activity", c.activity)
							put("requirement", c.requirement)
							put("grantBy", c.grantBy)
							put("separate", c.separate)
							put("pack", c.pack)
							put("sources", JsonArray(c.sources.map { JsonPrimitive(it) }))
						},
					)
				}
				is UnsupportedSemantics -> put("semantics", reason.semantics)
				PolicyPending -> Unit
			}
		}
}

data class InthGateResult(
	val open: Boolean,
	val reasons: List<InthGateReason>,
	/** The earliest instant the outcome can change without a new act. */
	val nextChangeAt: String?,
)

/**
 * `gate(o, input)` from `@inth/policy-packs/gate`, ported line for line so a native SDK
 * can read a permission before JavaScript starts (impl/sdk.md §4.7). Same inputs, same
 * reasons in the same order; `packages/native-protocol/policy-gate/cases.json` holds it
 * to the engine and to `packages/policy-packs/vectors/gate.json`. The twin of
 * `InthPolicyGate` in Swift.
 *
 * Throws [InthGateCalendarException] only for an instant or period the engine would also
 * reject.
 */
class InthPolicyGate(
	val policy: InthGatePolicy,
	val state: InthGateState,
	val delivered: InthGateDeliveries,
	val at: String,
	/** The scope whose notices count. */
	val scope: String = "device",
	/** Semantics flags the client supports; null means every flag. */
	val semantics: List<String>? = null,
) {
	private enum class NoticeKind { FIRST_LAYER, SETTINGS_LINK, NOTICE_AT_COLLECTION }

	private fun syntheticKey(purpose: String) = "purpose:$purpose"

	private fun noticeKind(notice: InthGatePolicy.Notice): NoticeKind =
		when {
			notice.id == SETTINGS_LINK_NOTICE -> NoticeKind.SETTINGS_LINK
			notice.placement == "first-layer" -> NoticeKind.FIRST_LAYER
			else -> NoticeKind.NOTICE_AT_COLLECTION
		}

	/** D16: who may meet a constraint naming `actor`. */
	private fun actorMeets(
		by: String,
		actor: String,
	): Boolean =
		when (actor) {
			"guardian" -> by == "guardian"
			"self" -> by == "subject"
			else -> true
		}

	private fun settingsLinkShown(notice: InthGatePolicy.Notice): Boolean =
		notice.operations.any { policy.operationsByKey[it]?.synthetic == false }

	private fun currentNotice(
		kind: NoticeKind,
		key: String,
	): InthGatePolicy.Notice? = policy.notices.firstOrNull { noticeKind(it) == kind && it.scope == scope && key in it.operations }

	private fun settingsLinkDelivered(key: String): Boolean {
		val link = currentNotice(NoticeKind.SETTINGS_LINK, key) ?: return false
		return settingsLinkShown(link) && link.version in delivered.notices
	}

	private class NoticeStatus(
		val current: Boolean,
		val until: InthGateInstant?,
		val id: String,
	)

	private fun noticeStatus(key: String): NoticeStatus {
		val notice = currentNotice(NoticeKind.FIRST_LAYER, key)
		if (notice == null) {
			val link = currentNotice(NoticeKind.SETTINGS_LINK, key)
			if (link != null) return NoticeStatus(settingsLinkDelivered(key), null, link.id)
		}
		val id = notice?.id ?: "first-layer"
		val deliveredAt = notice?.let { delivered.notices[it.version] } ?: return NoticeStatus(false, null, id)
		val until = InthGateCalendar.earliest(deliveredAt, policy.duties.noticeRepeat ?: emptyList())
		return NoticeStatus(until == null || InthGateCalendar.parseInstant(at) < until, until, id)
	}

	private fun collectionNoticeDelivered(key: String): Boolean {
		if (policy.duties.noticeAtCollection != true) return true
		val notice = currentNotice(NoticeKind.NOTICE_AT_COLLECTION, key) ?: return false
		return notice.version in delivered.notices
	}

	private fun siteRouteDelivered(key: String): Boolean = key in delivered.objectionRoutes || settingsLinkDelivered(key)

	private fun routeDelivered(op: InthGatePolicy.Operation): Boolean {
		if (!op.synthetic) return siteRouteDelivered(op.key)
		// A synthetic operation's route counts when every site operation of its purpose has one (§10.7).
		val purpose = op.purposes.firstOrNull()
		val site = policy.operations.filter { !it.synthetic && purpose != null && purpose in it.purposes }
		val every = site.isNotEmpty() && site.all { siteRouteDelivered(it.key) }
		val link = currentNotice(NoticeKind.SETTINGS_LINK, op.key)
		if (link != null) return every && site.any { it.key in link.operations }
		return op.key in delivered.objectionRoutes || every
	}

	private fun objected(op: InthGatePolicy.Operation): Boolean =
		state.objections.any { o -> o.operation == op.key || op.purposes.any { o.operation == syntheticKey(it) } }

	/**
	 * A later refusal answers a constraint: an ordinary refusal of the operation or of the
	 * constraint's purpose answers every constraint on it; a separate refusal only the
	 * separate constraint naming the same operation, purpose and activity (D23).
	 */
	private fun refusedAfter(
		grant: InthGateState.Grant,
		key: String,
		c: InthGatePolicy.Constraint,
	): Boolean =
		state.refusals.any { r ->
			when {
				r.seq <= grant.seq -> false
				r.activity != null -> c.separate && r.target == key && r.purpose == c.purpose && r.activity == c.activity
				else -> r.target == key || r.target == syntheticKey(c.purpose)
			}
		}

	private fun grantCovers(
		grant: InthGateState.Grant,
		op: InthGatePolicy.Operation,
		c: InthGatePolicy.Constraint,
	): Boolean {
		if (!actorMeets(grant.by, c.grantBy)) return false
		if (c.separate) return grant.target == op.key && grant.purpose == c.purpose && grant.activity == c.activity
		if (grant.activity != null) return false
		if (op.synthetic || policy.granularity[c.purpose] == InthGatePolicy.Granularity.OPERATION) {
			return grant.target == op.key
		}
		return grant.target == op.key || grant.target == syntheticKey(c.purpose)
	}

	private class Outcome(
		val reasons: List<InthGateReason>,
		val expiresAt: InthGateInstant?,
	)

	private fun consentReason(
		op: InthGatePolicy.Operation,
		c: InthGatePolicy.Constraint,
	): Outcome {
		val candidates = state.grants.filter { grantCovers(it, op, c) && !refusedAfter(it, op.key, c) }
		var failure: InthGateReason? = null
		for (grant in candidates) {
			val deadline = InthGateCalendar.earliest(grant.at, policy.duties.consentMax ?: emptyList())
			if (deadline != null && InthGateCalendar.parseInstant(at) >= deadline) {
				// At or before `at`, so within year 9999.
				failure = InthGateReason.GrantExpired(c.purpose, InthGateCalendar.toInstant(deadline) ?: "")
				continue
			}
			val before = policy.duties.invalidateGrantsBefore?.get(c.purpose)
			if (before != null && InthGateCalendar.parseInstant(grant.at) <= InthGateCalendar.parseInstant(before)) {
				failure = InthGateReason.GrantInvalidated(c.purpose, before)
				continue
			}
			return Outcome(emptyList(), deadline)
		}
		if (failure != null) return Outcome(listOf(failure), null)
		return Outcome(listOf(InthGateReason.NoGrant(c.purpose, c.grantBy, if (c.separate) c.activity else null)), null)
	}

	/**
	 * A migrated vendor denial (D11) closes the operation under any non-exempt
	 * requirement until a later effective grant naming that operation.
	 */
	private fun migratedDenial(
		op: InthGatePolicy.Operation,
		constraints: List<InthGatePolicy.Constraint>,
	): Boolean {
		if (constraints.all { it.requirement == "exempt" }) return false
		return state.refusals.any { r ->
			r.migrated == true && r.target == op.key &&
				state.grants.none { it.seq > r.seq && it.activity == null && it.target == op.key }
		}
	}

	/** Exercised rights and active signal bindings that target the operation (D1). */
	private fun blockedByRestrictions(key: String): MutableList<InthGateReason> {
		val reasons = mutableListOf<InthGateReason>()
		for (right in policy.rights) {
			if (right.targets.none { it.operation == key }) continue
			for (exercised in state.rights) {
				if (exercised.right == right.id) reasons += InthGateReason.RightExercised(right.id, exercised.scope)
			}
		}
		for (signal in state.signals) {
			if (signal.liftedAt != null) continue
			val bound = policy.signals.any { it.activity == signal.activity && it.right == signal.right }
			val right = policy.rights.firstOrNull { it.id == signal.right }
			if (bound && right?.targets?.any { it.operation == key && it.activity == signal.activity } == true) {
				reasons += InthGateReason.SignalActive(signal.activity, signal.right)
			}
		}
		return reasons
	}

	private fun constraintReasons(
		op: InthGatePolicy.Operation,
		c: InthGatePolicy.Constraint,
	): Outcome =
		when (c.requirement) {
			// Opt-out is enforced through rights and signal targets above (D1).
			"exempt", "opt-out" -> Outcome(emptyList(), null)
			"notice" -> {
				val notice = noticeStatus(op.key)
				Outcome(
					if (notice.current) emptyList() else listOf(InthGateReason.NoticeUndelivered(notice.id)),
					if (notice.current) notice.until else null,
				)
			}
			"objectable" -> {
				val reasons = mutableListOf<InthGateReason>()
				val notice = noticeStatus(op.key)
				if (!notice.current) reasons += InthGateReason.NoticeUndelivered(notice.id)
				if (!routeDelivered(op)) reasons += InthGateReason.ObjectionRouteUndelivered(op.key)
				if (objected(op)) reasons += InthGateReason.Objected(op.key)
				Outcome(reasons, if (notice.current) notice.until else null)
			}
			"consent" -> consentReason(op, c)
			else -> Outcome(listOf(InthGateReason.Prohibited(c)), null)
		}

	fun gate(key: String): InthGateResult {
		val op = policy.operationsByKey[key]
			?: return InthGateResult(false, listOf(InthGateReason.UnknownOperation(key)), null)
		val constraints = policy.constraintsByOperation[key] ?: emptyList()
		val reasons = blockedByRestrictions(key)
		semantics?.let { flags ->
			val supported = flags.toSet()
			for (flag in op.requires ?: emptyList()) {
				if (flag !in supported) reasons += InthGateReason.UnsupportedSemantics(flag)
			}
		}
		if (!collectionNoticeDelivered(key)) {
			reasons += InthGateReason.NoticeUndelivered(currentNotice(NoticeKind.NOTICE_AT_COLLECTION, key)?.id ?: NOTICE_AT_COLLECTION)
		}
		if (migratedDenial(op, constraints)) reasons += InthGateReason.MigratedDenial(key)
		var next: InthGateInstant? = null
		for (c in constraints) {
			val result = constraintReasons(op, c)
			reasons += result.reasons
			val expiresAt = result.expiresAt
			if (expiresAt != null && (next == null || expiresAt < next)) next = expiresAt
		}
		val unique = reasons.distinct()
		// A deadline past year 9999 is later than every instant the gate can be asked about.
		return InthGateResult(unique.isEmpty(), unique, next?.let(InthGateCalendar::toInstant))
	}

	/** D12: `has(purpose)` gates the synthetic operation. */
	fun hasPurpose(purpose: String): Boolean = gate(syntheticKey(purpose)).open

	/** D12: a service gates its base operation, or `service/operation`. */
	fun hasService(
		service: String,
		operation: String? = null,
	): Boolean = gate(if (operation == null) service else "$service/$operation").open

	/**
	 * Advisory (§10.7): no exercised right and no active signal binding blocks the
	 * activity. Gates stay the authority.
	 */
	fun allows(activity: String): Boolean {
		val exercised = policy.rights.any { right -> activity in right.activities && state.rights.any { it.right == right.id } }
		val signalled = state.signals.any { s ->
			s.liftedAt == null && s.activity == activity && policy.signals.any { it.activity == s.activity && it.right == s.right }
		}
		return !exercised && !signalled
	}

	companion object {
		const val SETTINGS_LINK_NOTICE = "@settings-link"
		const val NOTICE_AT_COLLECTION = "notice-at-collection"
	}
}
