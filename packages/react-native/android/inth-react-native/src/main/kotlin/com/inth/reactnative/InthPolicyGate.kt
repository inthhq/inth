package com.inth.reactnative

import com.inth.core.policies.Activity
import com.inth.core.policies.Actor
import com.inth.core.policies.AgeInput
import com.inth.core.policies.CardPosition
import com.inth.core.policies.ClearedRestrictions
import com.inth.core.policies.Constraint as CoreConstraint
import com.inth.core.policies.Container
import com.inth.core.policies.CoverageKind
import com.inth.core.policies.CoverageStatus
import com.inth.core.policies.Deliveries
import com.inth.core.policies.EdgeStyle
import com.inth.core.policies.FirstLayer
import com.inth.core.policies.GateInput
import com.inth.core.policies.GateReason as CoreGateReason
import com.inth.core.policies.GpcHandling
import com.inth.core.policies.Grant as CoreGrant
import com.inth.core.policies.GrantBy
import com.inth.core.policies.NoticePlacement
import com.inth.core.policies.NoticeVersion
import com.inth.core.policies.Objection as CoreObjection
import com.inth.core.policies.ObjectionPlacement
import com.inth.core.policies.Purpose
import com.inth.core.policies.Refusal as CoreRefusal
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedAge
import com.inth.core.policies.ResolvedSettings
import com.inth.core.policies.ResolvedOperation
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.ResolvedRight
import com.inth.core.policies.RightRestriction as CoreRightRestriction
import com.inth.core.policies.RightRestrictionKind
import com.inth.core.policies.RightScope
import com.inth.core.policies.RightTarget as CoreRightTarget
import com.inth.core.policies.Scope
import com.inth.core.policies.ScopeAdapters
import com.inth.core.policies.ScopeLastApplied
import com.inth.core.policies.ScopeRevisions
import com.inth.core.policies.SessionState
import com.inth.core.policies.SignalBinding as CoreSignalBinding
import com.inth.core.policies.SignalKind
import com.inth.core.policies.SignalRestriction as CoreSignalRestriction
import com.inth.core.policies.VendorsMode
import com.inth.core.policies.gate as coreGate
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

private inline fun <reified E : Enum<E>> parseWire(
	entries: List<E>,
	wire: (E) -> String,
	value: String,
	label: String,
): E = entries.firstOrNull { wire(it) == value } ?: throw IllegalArgumentException("unknown $label: $value")

private fun parsePurpose(value: String): Purpose = parseWire(Purpose.entries, { it.wire }, value, "purpose")
private fun parseActivity(value: String): Activity = parseWire(Activity.entries, { it.wire }, value, "activity")
private fun parseRequirement(value: String): Requirement = parseWire(Requirement.entries, { it.wire }, value, "requirement")
private fun parseActor(value: String): Actor = parseWire(Actor.entries, { it.wire }, value, "actor")
private fun parseScope(value: String): Scope = parseWire(Scope.entries, { it.wire }, value, "scope")
private fun parseGrantBy(value: String): GrantBy = parseWire(GrantBy.entries, { it.wire }, value, "grantBy")
private fun parseNoticePlacement(value: String): NoticePlacement =
	parseWire(NoticePlacement.entries, { it.wire }, value, "notice placement")
private fun parseVendorsMode(value: String): VendorsMode =
	parseWire(VendorsMode.entries, { it.wire }, value, "vendors mode")
private fun parseFirstLayer(value: String): FirstLayer =
	parseWire(FirstLayer.entries, { it.wire }, value, "first layer floor")
private fun parseObjectionPlacement(value: String): ObjectionPlacement =
	parseWire(ObjectionPlacement.entries, { it.wire }, value, "objection placement")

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
	val settings: PolicySettings,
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

	data class PolicySettings(
		val vendors: String?,
		val consentMax: List<String>?,
		val noticeRepeat: List<String>?,
		val invalidateGrantsBefore: Map<String, String>?,
		val noticeAtCollection: Boolean?,
		val firstLayerFloor: String? = null,
		val objectionPlacement: String? = null,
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

	internal val corePolicy: ResolvedPolicy by lazy(LazyThreadSafetyMode.PUBLICATION) {
		ResolvedPolicy(
			engine = "",
			artifact = "",
			coverage = CoverageStatus(territory = null, status = CoverageKind.UNKNOWN),
			age = ResolvedAge(input = AgeInput.Unknown, normalised = AgeInput.Unknown),
			operations = operations.map { op ->
				ResolvedOperation(
					key = op.key,
					service = null,
					vendor = null,
					purposes = op.purposes.map(::parsePurpose),
					synthetic = op.synthetic,
					activitiesByPack = emptyMap(),
					requires = op.requires,
				)
			},
			constraints = constraints.map { c ->
				CoreConstraint(
					operation = c.operation,
					purpose = parsePurpose(c.purpose),
					activity = parseActivity(c.activity),
					requirement = parseRequirement(c.requirement),
					grantBy = parseActor(c.grantBy),
					separate = c.separate,
					pack = c.pack,
					sources = c.sources,
				)
			},
			rights = rights.map { r ->
				ResolvedRight(
					id = r.id,
					key = r.id,
					pack = "",
					sources = emptyList(),
					activities = r.activities.map(::parseActivity),
					titles = emptyMap(),
					placement = emptyList(),
					scope = RightScope.BOTH,
					targets = r.targets.map { t ->
						CoreRightTarget(
							operation = t.operation,
							purpose = parsePurpose(t.purpose),
							activity = parseActivity(t.activity),
						)
					},
				)
			},
			signals = signals.map { s ->
				CoreSignalBinding(
					signal = SignalKind.GPC,
					activity = parseActivity(s.activity),
					handling = GpcHandling.REQUIRED,
					right = s.right,
				)
			},
			settings = ResolvedSettings(
				firstLayerFloor = settings.firstLayerFloor?.let(::parseFirstLayer),
				objectionPlacement = settings.objectionPlacement?.let(::parseObjectionPlacement),
				vendors = settings.vendors?.let(::parseVendorsMode),
				consentMax = settings.consentMax,
				noticeRepeat = settings.noticeRepeat,
				invalidateGrantsBefore = settings.invalidateGrantsBefore?.entries?.associate { (k, v) -> parsePurpose(k) to v },
				noticeAtCollection = settings.noticeAtCollection,
			),
			notices = notices.map { n ->
				NoticeVersion(
					id = n.id,
					version = n.version,
					placement = parseNoticePlacement(n.placement),
					scope = parseScope(n.scope),
					operations = n.operations,
				)
			},
			templateSet = null,
			agentOptOutRequiresSignedPermission = false,
			container = Container.Card(CardPosition.START),
			edgeStyle = EdgeStyle.INSET,
			close = false,
			block = false,
			preselected = emptyList(),
			hash = hash,
		)
	}

	/**
	 * Consent per operation when vendors = choice or the purpose mixes requirements
	 * across its site operations; else per purpose (spec §3). A purpose with no declared
	 * services of its own has only `purpose:<q>`, which stays per purpose.
	 */
	private fun purposeGranularity(purpose: String): Granularity {
		val siteOps = operations.filter { !it.synthetic && !it.key.startsWith("purpose:") && purpose in it.purposes }
		if (siteOps.isEmpty()) return Granularity.PURPOSE
		if (settings.vendors == "choice") return Granularity.OPERATION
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
			val settings = json.obj("settings")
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
				settings = PolicySettings(
					firstLayerFloor = settings.stringOrNull("firstLayerFloor"),
					objectionPlacement = settings.stringOrNull("objectionPlacement"),
					vendors = settings.stringOrNull("vendors"),
					consentMax = settings.stringsOrNull("consentMax"),
					noticeRepeat = settings.stringsOrNull("noticeRepeat"),
					invalidateGrantsBefore = (settings["invalidateGrantsBefore"] as? JsonObject)?.let { before ->
						before.keys.associateWith { before.string(it) }
					},
					noticeAtCollection = settings.booleanField("noticeAtCollection"),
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
		val optedBackInAt: String?,
	)

	internal val coreState: SessionState by lazy(LazyThreadSafetyMode.PUBLICATION) {
		SessionState(
			seq = 0,
			revisions = ScopeRevisions(),
			lastApplied = ScopeLastApplied(),
			seen = emptyList(),
			grants = grants.map { g ->
				CoreGrant(
					target = g.target,
					purpose = g.purpose?.let(::parsePurpose),
					activity = g.activity?.let(::parseActivity),
					by = parseGrantBy(g.by),
					scope = Scope.DEVICE,
					at = g.at,
					seq = g.seq,
					requestId = "",
				)
			},
			refusals = refusals.map { r ->
				CoreRefusal(
					target = r.target,
					purpose = r.purpose?.let(::parsePurpose),
					activity = r.activity?.let(::parseActivity),
					scope = Scope.DEVICE,
					at = "",
					seq = r.seq,
					requestId = "",
					migrated = r.migrated,
				)
			},
			rights = rights.map { r ->
				CoreRightRestriction(
					kind = RightRestrictionKind.OPT_OUT,
					right = r.right,
					scope = parseScope(r.scope),
					at = "",
					seq = 0,
					requestId = "",
				)
			},
			objections = objections.map { o ->
				CoreObjection(
					operation = o.operation,
					scope = Scope.DEVICE,
					at = "",
					seq = 0,
					requestId = "",
				)
			},
			signals = signals.map { s ->
				CoreSignalRestriction(
					signal = SignalKind.GPC,
					activity = parseActivity(s.activity),
					right = s.right,
					scope = Scope.DEVICE,
					firstSeenAt = "",
					seq = 0,
					requestId = "",
					optedBackInAt = s.optedBackInAt,
				)
			},
			pendingOptBackIns = emptyList(),
			cleared = ClearedRestrictions(),
			acknowledgements = emptyList(),
			adapters = ScopeAdapters(),
			log = emptyList(),
		)
	}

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
				signals = json.list("signals").map { Signal(it.string("activity"), it.string("right"), it.stringOrNull("optedBackInAt")) },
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

private fun CoreGateReason.toBridgeReason(): InthGateReason =
	when (this) {
		is CoreGateReason.RightExercised -> InthGateReason.RightExercised(right = right, scope = scope.wire)
		is CoreGateReason.SignalActive -> InthGateReason.SignalActive(activity = activity.wire, right = right)
		is CoreGateReason.NoticeUndelivered -> InthGateReason.NoticeUndelivered(notice = notice)
		is CoreGateReason.ObjectionRouteUndelivered -> InthGateReason.ObjectionRouteUndelivered(operation = operation)
		is CoreGateReason.Objected -> InthGateReason.Objected(operation = operation)
		is CoreGateReason.MigratedDenial -> InthGateReason.MigratedDenial(operation = operation)
		is CoreGateReason.NoGrant -> InthGateReason.NoGrant(purpose = purpose.wire, grantBy = grantBy.wire, activity = activity?.wire)
		is CoreGateReason.GrantExpired -> InthGateReason.GrantExpired(purpose = purpose.wire, deadline = deadline)
		is CoreGateReason.GrantInvalidated -> InthGateReason.GrantInvalidated(purpose = purpose.wire, before = before)
		is CoreGateReason.Prohibited -> InthGateReason.Prohibited(
			constraint = InthGatePolicy.Constraint(
				operation = constraint.operation,
				purpose = constraint.purpose.wire,
				activity = constraint.activity.wire,
				requirement = constraint.requirement.wire,
				grantBy = constraint.grantBy.wire,
				separate = constraint.separate,
				pack = constraint.pack,
				sources = constraint.sources,
			),
		)
		is CoreGateReason.UnknownOperation -> InthGateReason.UnknownOperation(operation = operation)
		is CoreGateReason.UnsupportedSemantics -> InthGateReason.UnsupportedSemantics(semantics = semantics)
	}

/**
 * Bridge adapter delegating to `com.inth.core.policies.gate` in `inth-core` so a native SDK
 * can read a permission before JavaScript starts (impl/sdk.md §4.7). Keeps the bridge's
 * public API and existing conformance tests intact.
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
	private val coreInput: GateInput by lazy(LazyThreadSafetyMode.PUBLICATION) {
		GateInput(
			policy = policy.corePolicy,
			state = state.coreState,
			delivered = Deliveries(notices = delivered.notices, objectionRoutes = delivered.objectionRoutes),
			at = at,
			scope = parseScope(scope),
			semantics = semantics,
		)
	}

	fun gate(key: String): InthGateResult =
		try {
			val result = coreGate(key, coreInput)
			InthGateResult(
				open = result.open,
				reasons = result.reasons.map { it.toBridgeReason() },
				nextChangeAt = result.nextChangeAt,
			)
		} catch (error: IllegalArgumentException) {
			throw InthGateCalendarException(error.message ?: "Invalid gate input")
		}

	/** D12: `has(purpose)` gates the synthetic operation. */
	fun hasPurpose(purpose: String): Boolean = gate("purpose:$purpose").open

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
			s.optedBackInAt == null && s.activity == activity && policy.signals.any { it.activity == s.activity && it.right == s.right }
		}
		return !exercised && !signalled
	}

	companion object {
		const val SETTINGS_LINK_NOTICE = "@settings-link"
		const val NOTICE_AT_COLLECTION = "notice-at-collection"
	}
}
