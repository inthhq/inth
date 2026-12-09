package com.inth.core.session

import com.inth.core.InthInternalApi
import com.inth.core.policies.Act
import com.inth.core.policies.ActAdapterRecord
import com.inth.core.policies.ActSource
import com.inth.core.policies.Action
import com.inth.core.policies.Activity
import com.inth.core.policies.Actor
import com.inth.core.policies.ActorInfo
import com.inth.core.policies.ActorType
import com.inth.core.policies.AdapterKind
import com.inth.core.policies.AgeInput
import com.inth.core.policies.AllowMode
import com.inth.core.policies.Authorization
import com.inth.core.policies.AuthorizationKind
import com.inth.core.policies.ClearedRestrictions
import com.inth.core.policies.ConfirmedBy
import com.inth.core.policies.Constraint
import com.inth.core.policies.Container
import com.inth.core.policies.CoverageKind
import com.inth.core.policies.CoverageStatus
import com.inth.core.policies.EdgeStyle
import com.inth.core.policies.Grant
import com.inth.core.policies.GrantBy
import com.inth.core.policies.GpcSetting
import com.inth.core.policies.GpcHandling
import com.inth.core.policies.Interval
import com.inth.core.policies.NoticePlacement
import com.inth.core.policies.NoticeVersion
import com.inth.core.policies.Objection
import com.inth.core.policies.Observed
import com.inth.core.policies.PendingOptBackIn
import com.inth.core.policies.PolicyDecodeException
import com.inth.core.policies.PreparedBy
import com.inth.core.policies.Purpose
import com.inth.core.policies.ROOT_REVISION
import com.inth.core.policies.RecordField
import com.inth.core.policies.RecordLanguageMode
import com.inth.core.policies.Refusal
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedAdapter
import com.inth.core.policies.ResolvedAge
import com.inth.core.policies.ResolvedSettings
import com.inth.core.policies.ResolvedOperation
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.ResolvedRight
import com.inth.core.policies.RightIcon
import com.inth.core.policies.RightPlacement
import com.inth.core.policies.RightRestriction
import com.inth.core.policies.RightRestrictionKind
import com.inth.core.policies.RightScope
import com.inth.core.policies.RightTarget
import com.inth.core.policies.Scope
import com.inth.core.policies.ScopeAdapters
import com.inth.core.policies.ScopeLastApplied
import com.inth.core.policies.ScopeObservedSeq
import com.inth.core.policies.ScopeRevisions
import com.inth.core.policies.SessionState
import com.inth.core.policies.SignalBinding
import com.inth.core.policies.SignalKind
import com.inth.core.policies.SignalRestriction
import com.inth.core.policies.SignalTargetBinding
import com.inth.core.policies.StoredAdapterRecord
import com.inth.core.policies.VendorsMode
import com.inth.core.policies.Acknowledgement
import com.inth.core.policies.DismissAction
import com.inth.core.policies.FirstLayer
import com.inth.core.policies.ObjectionPlacement
import com.inth.core.policies.AgentsGrantMode
import com.inth.core.policies.asReqBoolean
import com.inth.core.policies.asReqInt
import com.inth.core.policies.asReqObject
import com.inth.core.policies.asReqString
import com.inth.core.policies.compareCodeUnits
import com.inth.core.policies.decodeConstraint
import com.inth.core.policies.decodeContainer
import com.inth.core.policies.encodeConstraint
import com.inth.core.policies.encodeContainer
import com.inth.core.policies.isSyntheticKey
import com.inth.core.policies.nullableString
import com.inth.core.policies.optArray
import com.inth.core.policies.optBoolean
import com.inth.core.policies.optInt
import com.inth.core.policies.optObject
import com.inth.core.policies.optString
import com.inth.core.policies.optStrings
import com.inth.core.policies.parseJsonObject
import com.inth.core.policies.reqArray
import com.inth.core.policies.reqAdapterVersion
import com.inth.core.policies.reqBoolean
import com.inth.core.policies.reqField
import com.inth.core.policies.reqInt
import com.inth.core.policies.reqObject
import com.inth.core.policies.reqString
import com.inth.core.policies.reqStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/** Schema-3 wire route paths under the Inth project URL. */
@InthInternalApi
public object V3Routes {
	public const val INIT: String = "/v1/consent/init"
	public const val STATE: String = "/v1/consent/state"
	public const val COMMANDS: String = "/v1/consent/commands"
	public const val IMPRESSIONS: String = "/v1/consent/impressions"
	public const val MANIFEST: String = "/v1/consent/manifest"
	public const val WORDING: String = "/v1/consent/wording"
}

public const val V3_BATCH_MAX_COMMANDS: Int = 20
public const val V3_BATCH_MAX_BYTES: Int = 32 * 1024
public const val V3_ENVELOPE_BODY_MAX_BYTES: Int = 16 * 1024
public const val V3_SHOWN_MAX_PENDING: Int = 500
public const val V3_ADAPTER_RECORD_MAX_CHARS: Int = 16_384
public const val V3_COMMAND_MAX_ADAPTERS: Int = 8
public const val V3_EXPERIMENT_MAX_CHARS: Int = 128

/** Semantics flags supported by this SDK (matching `SEMANTICS_BY_VERSION['2.0']`). */
public val SUPPORTED_SEMANTICS: List<String> = listOf(
	"age-range",
	"joint-consent",
	"notice-at-collection",
	"objection-route",
	"per-operation-switches",
	"separate-grants",
	"two-step-opt-back-in",
)

/** The authorization ref the mirror uses for the batch identity token. */
internal const val IDENTITY_TOKEN_REF: String = "identity-token"

internal const val TWO_STEP_WINDOW_MS: Long = 15L * 60L * 1000L

// ---------------------------------------------------------------------------
// Age parameter & cell helpers (matching packages/sdk/schema/src/api/v3/age.model.ts & policy-packs)

public fun isValidAgeRange(input: AgeInput.Range): Boolean {
	if (input.atLeast == null && input.below == null) return false
	if (input.atLeast != null && input.atLeast < 0) return false
	if (input.below != null && input.below < 1) return false
	if (input.atLeast != null && input.below != null && input.below <= input.atLeast) return false
	return true
}

/** Widens a known age outward to the release's bounds (`ageCell`). */
public fun ageCell(input: AgeInput, ageBounds: List<Int>): AgeInput {
	if (input !is AgeInput.Range) return AgeInput.Unknown
	if (input.atLeast != null && input.atLeast < 0) throw IllegalArgumentException("Invalid age atLeast: ${input.atLeast}")
	if (input.below != null && input.below < 1) throw IllegalArgumentException("Invalid age below: ${input.below}")
	if (input.atLeast != null && input.below != null && input.below <= input.atLeast) {
		throw IllegalArgumentException("Invalid age range: ${input.atLeast}-${input.below}")
	}
	val lower = input.atLeast?.let { atLeast ->
		ageBounds.filter { it <= atLeast }.maxOrNull()
	}
	val upper = input.below?.let { below ->
		ageBounds.filter { it >= below }.minOrNull()
	}
	return AgeInput.Range(atLeast = lower, below = upper)
}

/** Encodes an [AgeInput] to the schema-3 `age` query/shown parameter grammar. */
public fun encodeAgeParam(input: AgeInput): String =
	when (input) {
		AgeInput.Unknown -> "unknown"
		is AgeInput.Range -> {
			if (input.atLeast == null && input.below == null) {
				"0-"
			} else {
				"${input.atLeast?.toString().orEmpty()}-${input.below?.toString().orEmpty()}"
			}
		}
	}

/** Parses a schema-3 `age` parameter (`unknown`, `13-16`, `16-`, `-13`), or null if invalid. */
public fun parseAgeParam(value: String): AgeInput? {
	if (value == "unknown") return AgeInput.Unknown
	val dash = value.indexOf('-')
	if (dash < 0 || value.indexOf('-', dash + 1) >= 0) return null
	val left = value.substring(0, dash)
	val right = value.substring(dash + 1)
	if (left.isEmpty() && right.isEmpty()) return null
	val atLeast = if (left.isEmpty()) null else left.toIntOrNull()?.takeIf { left == it.toString() && it >= 0 } ?: return null
	val below = if (right.isEmpty()) null else right.toIntOrNull()?.takeIf { right == it.toString() && it >= 1 } ?: return null
	val range = AgeInput.Range(atLeast = atLeast, below = below)
	return if (isValidAgeRange(range)) range else null
}

internal fun wireAge(age: AgeInput, ageBounds: List<Int>?): AgeInput {
	if (age !is AgeInput.Range || ageBounds == null) return age
	val cell = ageCell(age, ageBounds)
	return if (cell is AgeInput.Range && cell.atLeast == null && cell.below == null) {
		AgeInput.Range(atLeast = 0)
	} else {
		cell
	}
}

// ---------------------------------------------------------------------------
// Init v3 wire types

@InthInternalApi
public data class V3InitQuery(
	val b: String? = null,
	val age: String? = null,
	val lang: String? = null,
	/** The host's country override. The backend resolves the policy for it instead of the request's geo headers. */
	val country: String? = null,
	/** The host's region override, bare (`CA`) or prefixed (`US-CA`). */
	val region: String? = null,
)

public data class V3Artifact(
	val config: String,
	val digest: String,
	val engine: String,
	val registration: String?,
	val release: String,
)

public data class V3ServiceVendor(
	val id: String,
	val name: String,
	val legalName: String? = null,
	val privacyPolicyUrl: String? = null,
)

public data class V3ServiceInput(
	val id: String,
	val operations: List<String>,
	val purpose: Purpose,
	val vendor: V3ServiceVendor,
)

public data class V3EnvelopeInputs(
	val adapters: List<ResolvedAdapter> = emptyList(),
	val agentOptOutRequiresSignedPermission: Boolean = false,
	val legalLinks: Map<String, String> = emptyMap(),
	val reaskAfter: String? = null,
	val services: List<V3ServiceInput> = emptyList(),
)

public data class V3WordingSlot(
	val slot: String,
	val text: String,
	val locked: Boolean,
	val lang: String,
)

public data class V3Wording(
	val default: String,
	val language: String,
	val offer: List<String>,
	val placeholders: Map<String, List<String>> = emptyMap(),
	val slots: List<V3WordingSlot>,
	val templateSet: String,
)

public data class V3ResolutionAge(
	val input: AgeInput,
	val source: String,
)

public data class V3ResolutionPlace(
	val source: String,
	val territory: String?,
)

public data class V3Resolution(
	val age: V3ResolutionAge,
	val at: String,
	val packs: List<String>,
	val place: V3ResolutionPlace,
	val registration: String,
)

public data class V3Operation(
	val id: String,
	val purpose: Purpose,
	val alsoServes: List<Purpose>? = null,
	val requires: List<String>? = null,
	val service: String? = null,
	val synthetic: Boolean,
	val vendor: String? = null,
)

public data class V3Presentation(
	val block: Boolean = false,
	val close: Boolean,
	val container: Container,
	val edgeStyle: EdgeStyle,
	val preselected: List<Purpose> = emptyList(),
	val appearance: JsonObject? = null,
)

public data class V3Policy(
	val adapters: List<ResolvedAdapter> = emptyList(),
	val constraints: List<Constraint>,
	val coverage: CoverageStatus,
	val settings: ResolvedSettings,
	val hash: String,
	val notices: List<NoticeVersion>,
	val operations: List<V3Operation>,
	val presentation: V3Presentation,
	val rights: List<ResolvedRight>,
	val signals: List<SignalBinding>,
	val templateSet: String? = null,
)

@InthInternalApi
public data class V3InitOutput(
	val schema: Int = 3,
	val ageBounds: List<Int>,
	val artifact: V3Artifact,
	val envelopeInputs: V3EnvelopeInputs,
	val policy: V3Policy,
	val resolution: V3Resolution,
	val serverTime: String,
	val wording: V3Wording,
	val scriptRegistry: JsonElement? = null,
	/** Present while the project is an unclaimed temporary sandbox. */
	val unclaimed: V3Unclaimed? = null,
	/**
	 * Who the stock screens credit in the provider tag: `inth`, `c15t`, `consent` (an older
	 * name for `inth`) or `none`, which hides the tag. Only the backend decides it. Absent on an
	 * older backend, which the screens read as `inth`.
	 */
	val branding: String? = null,
) {
	public fun toJsonElement(): JsonObject = encodeV3InitOutput(this)

	public companion object {
		public fun isSchema3(json: JsonObject): Boolean {
			val p = json["schema"] as? JsonPrimitive ?: return false
			return !p.isString && p.content == "3"
		}

		public fun decode(json: String): V3InitOutput = decodeV3InitOutput(parseJsonObject(json, "V3InitOutput"))
		public fun decode(json: JsonObject): V3InitOutput = decodeV3InitOutput(json)
	}
}

/** `/init`'s `unclaimed`: the project is a temporary sandbox nobody has claimed, until [expiresAt]. */
public data class V3Unclaimed(
	/** RFC 3339 instant the sandbox expires. */
	val expiresAt: String,
)

public data class PolicyHashes(
	val artifact: String,
	val release: String,
	val config: String,
	val registration: String?,
	val policy: String,
	val templateSet: String,
)

/** Decoded `/v1/consent/init` view used by [ConsentSession]. */
public data class PolicyView(
	val policy: ResolvedPolicy,
	val ageBounds: List<Int>,
	val registration: String,
	val services: List<V3ServiceInput>,
	val wording: V3Wording,
	val adapters: List<ResolvedAdapter>,
	val legalLinks: Map<String, String>,
	val hashes: PolicyHashes,
	val resolution: V3Resolution,
	val rawInit: V3InitOutput,
)

/** Decodes `/init` schema-3 output into the engine's [ResolvedPolicy] (`toClientPolicy`). */
@InthInternalApi
public fun toClientPolicy(init: V3InitOutput): ResolvedPolicy {
	val wire = init.policy
	val activitiesByOperation = LinkedHashMap<String, LinkedHashMap<String, MutableSet<Activity>>>()
	for (c in wire.constraints) {
		val byPack = activitiesByOperation.getOrPut(c.operation) { LinkedHashMap() }
		byPack.getOrPut(c.pack) { LinkedHashSet() }.add(c.activity)
	}
	val operations = wire.operations.map { op ->
		val isPurposeKey = isSyntheticKey(op.id)
		val service =
			if (isPurposeKey || op.synthetic) {
				null
			} else {
				op.service ?: op.id.substringBefore('/').takeIf { it.isNotEmpty() }
			}
		val byPack = activitiesByOperation[op.id].orEmpty()
		val activitiesByPack = LinkedHashMap<String, List<Activity>>(byPack.size)
		for ((packId, acts) in byPack) {
			activitiesByPack[packId] = acts.sortedWith { a, b -> compareCodeUnits(a.wire, b.wire) }
		}
		val purposes = buildList {
			add(op.purpose)
			for (q in op.alsoServes.orEmpty()) {
				if (q != op.purpose) add(q)
			}
		}
		val vendor =
			if (isPurposeKey || op.synthetic) {
				null
			} else {
				op.vendor ?: init.envelopeInputs.services.firstOrNull { s ->
					op.id in s.operations || (service != null && s.id == service)
				}?.vendor?.id
			}
		val reqs = op.requires?.takeIf { it.isNotEmpty() }?.sortedWith(::compareCodeUnits)
		ResolvedOperation(
			key = op.id,
			service = service,
			vendor = vendor,
			purposes = purposes,
			synthetic = op.synthetic,
			activitiesByPack = activitiesByPack,
			requires = reqs,
		)
	}
	val ageInput = init.resolution.age.input
	val adapters = wire.adapters.takeIf { it.isNotEmpty() }
	return ResolvedPolicy(
		engine = init.artifact.engine,
		artifact = init.artifact.digest,
		coverage = wire.coverage,
		age = ResolvedAge(input = ageInput, normalised = ageInput),
		operations = operations,
		constraints = wire.constraints,
		rights = wire.rights.map { r -> r.copy(key = r.id, sources = emptyList()) },
		signals = wire.signals,
		settings = wire.settings,
		notices = wire.notices,
		templateSet = wire.templateSet ?: init.wording.templateSet,
		reaskAfter = init.envelopeInputs.reaskAfter,
		agentOptOutRequiresSignedPermission = init.envelopeInputs.agentOptOutRequiresSignedPermission,
		container = wire.presentation.container,
		edgeStyle = wire.presentation.edgeStyle,
		close = wire.presentation.close,
		block = wire.presentation.block,
		preselected = wire.presentation.preselected.toList(),
		appearance = wire.presentation.appearance,
		terms = null,
		adapters = adapters,
		hash = wire.hash,
	)
}

@InthInternalApi
public fun toPolicyView(init: V3InitOutput): PolicyView =
	PolicyView(
		policy = toClientPolicy(init),
		ageBounds = init.ageBounds,
		registration = init.resolution.registration,
		services = init.envelopeInputs.services,
		wording = init.wording,
		adapters = init.policy.adapters,
		legalLinks = init.envelopeInputs.legalLinks,
		hashes = PolicyHashes(
			artifact = init.artifact.digest,
			release = init.artifact.release,
			config = init.artifact.config,
			registration = init.artifact.registration,
			policy = init.policy.hash,
			templateSet = init.wording.templateSet,
		),
		resolution = init.resolution,
		rawInit = init,
	)

// ---------------------------------------------------------------------------
// State v3 wire types & seeding

@InthInternalApi
public data class V3StateRequest(
	val subjectId: String,
	val property: String?,
	val identityToken: String? = null,
) {
	public fun toJsonElement(): JsonObject = buildJsonObject {
		identityToken?.let { put("identityToken", it) }
		put("property", property?.let(::JsonPrimitive) ?: JsonNull)
		put("subjectId", subjectId)
	}
}

public data class V3StateAdapterRecord(
	val kind: AdapterKind,
	val version: String,
	val nativeInput: String?,
	val output: String,
)

public data class V3StateAdapters(
	val device: List<V3StateAdapterRecord> = emptyList(),
	val knownPerson: List<V3StateAdapterRecord> = emptyList(),
)

public data class V3StateGrant(
	val operation: String,
	val purpose: Purpose,
	val activity: Activity? = null,
	val actor: GrantBy,
	val scope: Scope,
	val at: String,
	val eventId: String,
	val requestId: String,
	val seq: Int,
	val legacy: Boolean,
)

public data class V3StateNotice(
	val version: String,
	val scope: Scope,
	val deliveredAt: String,
	val via: String,
)

public data class V3StateObjection(
	val target: String,
	val scope: Scope,
	val at: String,
	val eventId: String,
	val requestId: String,
	val seq: Int,
)

public data class V3StatePendingOptBackIn(
	val right: String,
	val scope: Scope,
	val requestId: String,
	val expiresAt: String,
)

public data class V3StateRefusal(
	val operation: String,
	val purpose: Purpose,
	val activity: Activity? = null,
	val scope: Scope,
	val at: String,
	val eventId: String,
	val requestId: String,
	val seq: Int,
	val migratedVendorDenial: Boolean,
)

public data class V3StateRight(
	val right: String,
	val scope: Scope,
	val exercisedAt: String,
	val eventId: String,
	val requestId: String,
	val seq: Int,
)

public data class V3StateSignal(
	val signal: SignalKind = SignalKind.GPC,
	val activity: Activity,
	val right: String,
	val scope: Scope,
	val firstSeenAt: String,
	val optedBackInAt: String?,
	val optedBackInRevision: String?,
	val requestId: String,
	val seq: Int,
	val status: String,
)

@InthInternalApi
public data class V3State(
	val adapters: V3StateAdapters = V3StateAdapters(),
	val grants: List<V3StateGrant> = emptyList(),
	val notices: List<V3StateNotice> = emptyList(),
	val objections: List<V3StateObjection> = emptyList(),
	val pendingOptBackIns: List<V3StatePendingOptBackIn> = emptyList(),
	val refusals: List<V3StateRefusal> = emptyList(),
	val revision: String = ROOT_REVISION,
	val revisions: ScopeRevisions = ScopeRevisions(),
	val rights: List<V3StateRight> = emptyList(),
	val signals: List<V3StateSignal> = emptyList(),
) {
	public fun toJsonElement(): JsonObject = encodeV3State(this)

	public companion object {
		public fun empty(): V3State = V3State()
		public fun decode(json: String): V3State = decodeV3State(parseJsonObject(json, "V3State"))
		public fun decode(json: JsonObject): V3State = decodeV3State(json)
		public fun decodeResponse(json: String): V3State = decodeV3State(parseJsonObject(json, "V3StateResponse").reqObject("state", "V3StateResponse"))
		public fun decodeResponse(json: JsonObject): V3State = decodeV3State(json.reqObject("state", "V3StateResponse"))
	}
}

internal data class StepOneSeed(
	val actor: ActorType,
	val authority: String?,
	val observed: Observed? = null,
	val resultingRevision: String? = null,
)

internal fun revisionNumber(revision: String): Int? {
	if (revision == ROOT_REVISION) return 0
	if (revision.length < 2 || revision[0] != 'r') return null
	for (i in 1 until revision.length) {
		if (revision[i] !in '0'..'9') return null
	}
	return revision.substring(1).toIntOrNull()
}

internal fun serverSeqOf(server: V3State?, requestId: String): Int? {
	if (server == null) return null
	var best: Int? = null
	fun check(req: String, seq: Int) {
		if (req == requestId && (best == null || seq > best!!)) best = seq
	}
	for (g in server.grants) check(g.requestId, g.seq)
	for (r in server.refusals) check(r.requestId, r.seq)
	for (r in server.rights) check(r.requestId, r.seq)
	for (o in server.objections) check(o.requestId, o.seq)
	for (s in server.signals) check(s.requestId, s.seq)
	return best
}

private fun objectionKey(target: String): String =
	if (target.startsWith("operation:")) target.removePrefix("operation:") else target

/** Seeds an engine [SessionState] from server [V3State] (`seedFromServer`). */
internal fun seedFromServer(
	server: V3State,
	stepOnes: Map<String, StepOneSeed> = emptyMap(),
): SessionState {
	val grants = server.grants.map { g ->
		Grant(
			target = g.operation,
			purpose = if (g.activity != null) g.purpose else null,
			activity = g.activity,
			by = g.actor,
			scope = g.scope,
			at = g.at,
			seq = g.seq,
			requestId = g.requestId,
			legacy = if (g.legacy) true else null,
		)
	}
	val refusals = server.refusals.map { r ->
		Refusal(
			target = r.operation,
			purpose = if (r.activity != null) r.purpose else null,
			activity = r.activity,
			scope = r.scope,
			at = r.at,
			seq = r.seq,
			requestId = r.requestId,
			migrated = if (r.migratedVendorDenial) true else null,
		)
	}
	val rights = server.rights.map { r ->
		RightRestriction(
			kind = RightRestrictionKind.OPT_OUT,
			right = r.right,
			scope = r.scope,
			at = r.exercisedAt,
			seq = r.seq,
			requestId = r.requestId,
		)
	}
	val objections = server.objections.map { o ->
		Objection(
			operation = objectionKey(o.target),
			scope = o.scope,
			at = o.at,
			seq = o.seq,
			requestId = o.requestId,
		)
	}
	var seq = maxOf(
		revisionNumber(server.revision) ?: 0,
		revisionNumber(server.revisions.device) ?: 0,
		revisionNumber(server.revisions.knownPerson) ?: 0,
	)
	for (g in grants) seq = maxOf(seq, g.seq)
	for (r in refusals) seq = maxOf(seq, r.seq)
	for (r in rights) seq = maxOf(seq, r.seq)
	for (o in objections) seq = maxOf(seq, o.seq)
	for (s in server.signals) {
		seq = maxOf(seq, s.seq)
		val lifted = s.optedBackInRevision?.let(::revisionNumber)
		if (lifted != null && lifted > seq) seq = lifted
	}
	val revision = if (seq == 0) ROOT_REVISION else "r$seq"
	val signals = server.signals.map { s ->
		if (s.status == "active") {
			SignalRestriction(
				signal = SignalKind.GPC,
				activity = s.activity,
				right = s.right,
				scope = s.scope,
				firstSeenAt = s.firstSeenAt,
				seq = s.seq,
				requestId = s.requestId,
			)
		} else {
			val liftedRev = when {
				s.status == "opted-back-in" ->
					if (s.optedBackInRevision != null && revisionNumber(s.optedBackInRevision) != null) s.optedBackInRevision else revision
				s.optedBackInRevision != null -> s.optedBackInRevision
				else -> null
			}
			SignalRestriction(
				signal = SignalKind.GPC,
				activity = s.activity,
				right = s.right,
				scope = s.scope,
				firstSeenAt = s.firstSeenAt,
				seq = s.seq,
				requestId = s.requestId,
				optedBackInAt = s.optedBackInAt ?: s.firstSeenAt,
				optedBackInRevision = liftedRev,
				absentAfterOptBackIn = s.status == "clear",
			)
		}
	}
	val pendingOptBackIns = server.pendingOptBackIns.map { p ->
		val stepOne = stepOnes[p.requestId]
		val stepObserved = stepOne?.observed
		val authority = if (stepOne == null) {
			if (p.scope == Scope.KNOWN_PERSON) "account:$IDENTITY_TOKEN_REF" else null
		} else {
			stepOne.authority
		}
		val expiresMs = parseIsoToEpochMs(p.expiresAt)
		PendingOptBackIn(
			right = p.right,
			scope = p.scope,
			requestId = p.requestId,
			at = formatIsoMillis(expiresMs - TWO_STEP_WINDOW_MS),
			resultingRevision = stepOne?.resultingRevision ?: revision,
			expectedSeq = seq,
			observedSeq = ScopeObservedSeq(
				device = revisionNumber(stepObserved?.revisions?.device ?: server.revisions.device),
				knownPerson = revisionNumber(stepObserved?.revisions?.knownPerson ?: server.revisions.knownPerson),
			),
			observedPending = stepObserved?.pending?.toList().orEmpty(),
			actor = stepOne?.actor ?: ActorType.SUBJECT,
			authority = authority,
		)
	}
	val deviceAdapters = LinkedHashMap<AdapterKind, StoredAdapterRecord>()
	val devSeq = revisionNumber(server.revisions.device) ?: 0
	for (rec in server.adapters.device) {
		deviceAdapters[rec.kind] = StoredAdapterRecord(
			version = rec.version,
			nativeInput = rec.nativeInput,
			output = rec.output,
			requestId = "",
			seq = devSeq,
		)
	}
	val personAdapters = LinkedHashMap<AdapterKind, StoredAdapterRecord>()
	val personSeq = revisionNumber(server.revisions.knownPerson) ?: 0
	for (rec in server.adapters.knownPerson) {
		personAdapters[rec.kind] = StoredAdapterRecord(
			version = rec.version,
			nativeInput = rec.nativeInput,
			output = rec.output,
			requestId = "",
			seq = personSeq,
		)
	}
	return SessionState(
		seq = seq,
		revisions = ScopeRevisions(device = server.revisions.device, knownPerson = server.revisions.knownPerson),
		lastApplied = ScopeLastApplied(device = null, knownPerson = null),
		seen = emptyList(),
		grants = grants,
		refusals = refusals,
		rights = rights,
		objections = objections,
		signals = signals,
		pendingOptBackIns = pendingOptBackIns,
		cleared = ClearedRestrictions(),
		acknowledgements = server.notices.map { n ->
			Acknowledgement(
				notice = n.version,
				version = n.version,
				scope = n.scope,
				at = n.deliveredAt,
			)
		},
		adapters = ScopeAdapters(device = deviceAdapters, knownPerson = personAdapters),
		log = emptyList(),
	)
}

internal fun serverDeliveries(server: V3State?): Map<String, String> {
	if (server == null) return emptyMap()
	val out = LinkedHashMap<String, String>()
	for (n in server.notices) {
		out.putIfAbsent(n.version, n.deliveredAt)
	}
	return out
}

// ---------------------------------------------------------------------------
// Commands v3 wire types

@InthInternalApi
public enum class V3CommandKind(public val wire: String) {
	CONSENT_SAVED("consent.saved"),
	NOTICE_ACKNOWLEDGED("notice.acknowledged"),
	PROMPT_DISMISSED("prompt.dismissed"),
	OPT_OUT_RECORDED("opt_out.recorded"),
	OPT_OUT_OPTED_BACK_IN("opt_out.opted_back_in"),
	SIGNAL_APPLIED("signal.applied");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }
		fun fromWire(value: String): V3CommandKind =
			byWire[value] ?: throw PolicyDecodeException("Unknown command kind: $value")
	}
}

public data class V3Decision(
	val operation: String,
	val purpose: Purpose,
	val value: Boolean,
	val constraintSources: List<String>,
	val activity: Activity? = null,
)

public sealed class V3WordingVariable {
	public data class Text(val value: String) : V3WordingVariable()
	public data class Count(val value: Double, val plural: String) : V3WordingVariable()
	public data class Date(val value: String, val formatted: String) : V3WordingVariable()
}

public data class V3CodeLabel(
	val slot: String,
	val text: String?,
	val source: String = "code",
	val nfc: Boolean? = null,
)

public data class V3CommandWording(
	val codeLabels: List<V3CodeLabel>,
	val language: String,
	val slots: List<String>,
	val templateSet: String,
	val variables: Map<String, V3WordingVariable>,
)

@InthInternalApi
public data class V3WireCommand(
	val kind: V3CommandKind,
	val action: Action,
	val target: String,
	val scope: Scope,
	val idempotencyKey: String,
	val requestId: String,
	val expectedRevision: String,
	val occurredAt: String,
	val actor: ActorInfo,
	val source: ActSource? = null,
	val control: String? = null,
	val envelope: String? = null,
	val viewRevision: String? = null,
	val decisions: List<V3Decision>? = null,
	val wording: V3CommandWording? = null,
	val notice: String? = null,
	val right: String? = null,
	val step: Int? = null,
	val signal: SignalKind? = null,
	val bindings: List<SignalTargetBinding>? = null,
	val adapters: List<ActAdapterRecord>? = null,
) {
	public fun toJsonElement(): JsonObject = encodeV3WireCommand(this)

	public companion object {
		public fun decode(json: JsonObject): V3WireCommand = decodeV3WireCommand(json)
	}
}

public data class V3Shown(
	val age: String,
	val artifact: String,
	val language: String,
	val pending: List<String>,
	val policy: String,
	val revisions: ScopeRevisions,
	val territory: String?,
)

public data class V3CommandBatchExperiment(
	val id: String,
	val arm: String,
) {
	public fun toJsonElement(): JsonObject = buildJsonObject {
		put("arm", arm)
		put("id", id)
	}
}

@InthInternalApi
public data class V3CommandBatch(
	val subjectId: String,
	val property: String?,
	val shown: V3Shown,
	val sdk: String,
	val identityToken: String? = null,
	val experiment: V3CommandBatchExperiment? = null,
	val observedSignals: List<SignalKind>,
	val envelopeBody: JsonObject? = null,
	val commands: List<V3WireCommand>,
) {
	public fun toJsonElement(): JsonObject = encodeV3CommandBatch(this)
}

public data class V3ImpressionShown(
	val age: String,
	val artifact: String,
	val language: String,
	val policy: String,
	val territory: String?,
)

public data class V3ImpressionJourney(
	val id: String,
	val scope: String,
)

@InthInternalApi
public data class V3ImpressionRequest(
	val subjectId: String,
	val property: String?,
	val experiment: V3CommandBatchExperiment,
	val shown: V3ImpressionShown,
	val sdk: String? = null,
	val journey: V3ImpressionJourney? = null,
) {
	public fun toJsonElement(): JsonObject = encodeV3ImpressionRequest(this)
}

@InthInternalApi
public sealed class V3CommandResult {
	public abstract val idempotencyKey: String

	public data class Recorded(
		override val idempotencyKey: String,
		val status: String,
		val effective: Boolean,
		val eventId: String,
		val resultingRevision: String,
		val verification: String,
		val receipt: String? = null,
		val verificationReason: String? = null,
	) : V3CommandResult()

	public data class Refused(
		override val idempotencyKey: String,
		val code: String,
	) : V3CommandResult()
}

@InthInternalApi
public data class V3CommandsResponse(
	val results: List<V3CommandResult>,
	val state: V3State,
	/** Digest of the release now in force, present only when it differs from `shown.artifact`. */
	val currentArtifact: String? = null,
) {
	public companion object {
		public fun decode(json: String): V3CommandsResponse = decodeV3CommandsResponse(parseJsonObject(json, "V3CommandsResponse"))
		public fun decode(json: JsonObject): V3CommandsResponse = decodeV3CommandsResponse(json)
	}
}

// ---------------------------------------------------------------------------
// JSON encoding & decoding

private fun decodeAgeInputLoose(el: JsonElement, ctx: String): AgeInput =
	when (el) {
		is JsonPrimitive -> {
			if (el.isString && el.content == "unknown") AgeInput.Unknown
			else throw PolicyDecodeException("$ctx must be 'unknown' or an age range object")
		}
		is JsonObject -> AgeInput.Range(
			atLeast = el.optInt("atLeast", ctx),
			below = el.optInt("below", ctx),
		)
		else -> throw PolicyDecodeException("$ctx must be 'unknown' or an age range object")
	}

private fun encodeAgeInput(age: AgeInput): JsonElement =
	when (age) {
		AgeInput.Unknown -> JsonPrimitive("unknown")
		is AgeInput.Range -> buildJsonObject {
			age.atLeast?.let { put("atLeast", it) }
			age.below?.let { put("below", it) }
		}
	}

private fun decodeInterval(obj: JsonObject, ctx: String): Interval =
	Interval(from = obj.reqString("from", ctx), until = obj.optString("until", ctx))

private fun encodeInterval(i: Interval): JsonObject =
	buildJsonObject {
		put("from", i.from)
		i.until?.let { put("until", it) }
	}

private fun decodeAdapters(arr: JsonArray?, ctx: String): List<ResolvedAdapter> =
	arr?.mapIndexed { i, el ->
		val obj = el.asReqObject("$ctx[$i]")
		ResolvedAdapter(
			kind = AdapterKind.fromWire(obj.reqString("kind", "$ctx[$i]")),
			version = obj.reqString("version", "$ctx[$i]"),
			options = obj.optObject("options", "$ctx[$i]"),
		)
	}.orEmpty()

private fun encodeAdapters(list: List<ResolvedAdapter>): JsonArray =
	JsonArray(
		list.map { a ->
			buildJsonObject {
				put("kind", a.kind.wire)
				a.options?.let { put("options", it) }
				put("version", a.version)
			}
		},
	)

private fun decodeSettingsV3(json: JsonObject, ctx: String): ResolvedSettings =
	ResolvedSettings(
		firstLayerFloor = json.optString("firstLayerFloor", ctx)?.let(FirstLayer::fromWire),
		rejectOnFirstLayer = json.optBoolean("rejectOnFirstLayer", ctx),
		equalProminence = json.optBoolean("equalProminence", ctx),
		preselected = json.optString("preselected", ctx)?.let(AllowMode::fromWire),
		pageBlocking = json.optString("pageBlocking", ctx)?.let(AllowMode::fromWire),
		onClose = json.optString("onClose", ctx)?.let(DismissAction::fromWire),
		onContinue = json.optString("onContinue", ctx)?.let(DismissAction::fromWire),
		objectionPlacement = json.optString("objectionPlacement", ctx)?.let(ObjectionPlacement::fromWire),
		noticeAtCollection = json.optBoolean("noticeAtCollection", ctx),
		vendors = json.optString("vendors", ctx)?.let(VendorsMode::fromWire),
		languagesOffer = json.optStrings("languagesOffer", ctx),
		languageDefault = json.optString("languageDefault", ctx),
		consentMax = json.optStrings("consentMax", ctx),
		refusalMin = json.optStrings("refusalMin", ctx),
		noticeRepeat = json.optStrings("noticeRepeat", ctx),
		recordRetentionMin = json.optStrings("recordRetentionMin", ctx),
		recordRetentionMax = json.optStrings("recordRetentionMax", ctx),
		recordFieldsForbidden = json.optStrings("recordFieldsForbidden", ctx)?.map(RecordField::fromWire),
		recordLanguage = json.optString("recordLanguage", ctx)?.let(RecordLanguageMode::fromWire),
		gpc = json.optArray("gpc", ctx)?.mapIndexed { i, el ->
			val obj = el.asReqObject("$ctx.gpc[$i]")
			GpcSetting(
				activity = Activity.fromWire(obj.reqString("activity", "$ctx.gpc[$i]")),
				handling = GpcHandling.fromWire(obj.reqString("handling", "$ctx.gpc[$i]")),
			)
		},
		signalStatus = json.optBoolean("signalStatus", ctx),
		agentsGrant = json.optString("agentsGrant", ctx)?.let(AgentsGrantMode::fromWire),
		unknownAgeAs = json.optInt("unknownAgeAs", ctx),
		invalidateGrantsBefore = json.optObject("invalidateGrantsBefore", ctx)?.let { obj ->
			LinkedHashMap<Purpose, String>(obj.size).also { out ->
				for ((k, v) in obj) {
					out[Purpose.fromWire(k)] = v.asReqString("$ctx.invalidateGrantsBefore.$k")
				}
			}
		},
	)

private fun encodeSettingsV3(d: ResolvedSettings): JsonObject =
	buildJsonObject {
		d.agentsGrant?.let { put("agentsGrant", it.wire) }
		d.consentMax?.let { put("consentMax", JsonArray(it.map(::JsonPrimitive))) }
		d.equalProminence?.let { put("equalProminence", it) }
		d.firstLayerFloor?.let { put("firstLayerFloor", it.wire) }
		d.gpc?.let { list ->
			put(
				"gpc",
				JsonArray(
					list.map { g ->
						buildJsonObject {
							put("activity", g.activity.wire)
							put("handling", g.handling.wire)
						}
					},
				),
			)
		}
		d.invalidateGrantsBefore?.let { map ->
			put("invalidateGrantsBefore", buildJsonObject { for ((k, v) in map) put(k.wire, v) })
		}
		d.languageDefault?.let { put("languageDefault", it) }
		d.languagesOffer?.let { put("languagesOffer", JsonArray(it.map(::JsonPrimitive))) }
		d.noticeAtCollection?.let { put("noticeAtCollection", it) }
		d.noticeRepeat?.let { put("noticeRepeat", JsonArray(it.map(::JsonPrimitive))) }
		d.objectionPlacement?.let { put("objectionPlacement", it.wire) }
		d.onClose?.let { put("onClose", it.wire) }
		d.onContinue?.let { put("onContinue", it.wire) }
		d.pageBlocking?.let { put("pageBlocking", it.wire) }
		d.preselected?.let { put("preselected", it.wire) }
		d.recordFieldsForbidden?.let { put("recordFieldsForbidden", JsonArray(it.map { f -> JsonPrimitive(f.wire) })) }
		d.recordLanguage?.let { put("recordLanguage", it.wire) }
		d.recordRetentionMax?.let { put("recordRetentionMax", JsonArray(it.map(::JsonPrimitive))) }
		d.recordRetentionMin?.let { put("recordRetentionMin", JsonArray(it.map(::JsonPrimitive))) }
		d.refusalMin?.let { put("refusalMin", JsonArray(it.map(::JsonPrimitive))) }
		d.rejectOnFirstLayer?.let { put("rejectOnFirstLayer", it) }
		d.signalStatus?.let { put("signalStatus", it) }
		d.unknownAgeAs?.let { put("unknownAgeAs", it) }
		d.vendors?.let { put("vendors", it.wire) }
	}

internal fun decodeV3InitOutput(json: JsonObject): V3InitOutput {
	val ctx = "init"
	val schema = json.reqInt("schema", ctx)
	if (schema != 3) throw PolicyDecodeException("Unsupported init schema: $schema")

	val ageBounds = json.reqArray("ageBounds", ctx).mapIndexed { i, el -> el.asReqInt("$ctx.ageBounds[$i]") }
	val artObj = json.reqObject("artifact", ctx)
	val artifact = V3Artifact(
		config = artObj.reqString("config", "$ctx.artifact"),
		digest = artObj.reqString("digest", "$ctx.artifact"),
		engine = artObj.reqString("engine", "$ctx.artifact"),
		registration = artObj.nullableString("registration", "$ctx.artifact"),
		release = artObj.reqString("release", "$ctx.artifact"),
	)

	val eiObj = json.reqObject("envelopeInputs", ctx)
	val legalLinks = eiObj.optObject("legalLinks", "$ctx.envelopeInputs")?.let { mapObj ->
		LinkedHashMap<String, String>(mapObj.size).also { out ->
			for ((k, v) in mapObj) out[k] = v.asReqString("$ctx.envelopeInputs.legalLinks.$k")
		}
	}.orEmpty()
	val services = eiObj.optArray("services", "$ctx.envelopeInputs")?.mapIndexed { i, el ->
		val sCtx = "$ctx.envelopeInputs.services[$i]"
		val sObj = el.asReqObject(sCtx)
		val vObj = sObj.reqObject("vendor", sCtx)
		V3ServiceInput(
			id = sObj.reqString("id", sCtx),
			operations = sObj.reqStrings("operations", sCtx),
			purpose = Purpose.fromWire(sObj.reqString("purpose", sCtx)),
			vendor = V3ServiceVendor(
				id = vObj.reqString("id", "$sCtx.vendor"),
				name = vObj.reqString("name", "$sCtx.vendor"),
				legalName = vObj.optString("legalName", "$sCtx.vendor"),
				privacyPolicyUrl = vObj.optString("privacyPolicyUrl", "$sCtx.vendor"),
			),
		)
	}.orEmpty()
	val envelopeInputs = V3EnvelopeInputs(
		adapters = decodeAdapters(eiObj.optArray("adapters", "$ctx.envelopeInputs"), "$ctx.envelopeInputs.adapters"),
		agentOptOutRequiresSignedPermission = eiObj.optBoolean("agentOptOutRequiresSignedPermission", "$ctx.envelopeInputs") ?: false,
		legalLinks = legalLinks,
		reaskAfter = eiObj.optString("reaskAfter", "$ctx.envelopeInputs"),
		services = services,
	)

	val pObj = json.reqObject("policy", ctx)
	val pCtx = "$ctx.policy"
	val covObj = pObj.reqObject("coverage", pCtx)
	val coverage = CoverageStatus(
		territory = covObj.nullableString("territory", "$pCtx.coverage"),
		status = CoverageKind.fromWire(covObj.reqString("status", "$pCtx.coverage")),
		entry = covObj.optObject("entry", "$pCtx.coverage")?.let { decodeInterval(it, "$pCtx.coverage.entry") },
	)
	val presObj = pObj.reqObject("presentation", pCtx)
	val presentation = V3Presentation(
		block = presObj.optBoolean("block", "$pCtx.presentation") ?: false,
		close = presObj.reqBoolean("close", "$pCtx.presentation"),
		container = decodeContainer(presObj.reqObject("container", "$pCtx.presentation"), "$pCtx.presentation.container"),
		edgeStyle = EdgeStyle.fromWire(presObj.reqString("edgeStyle", "$pCtx.presentation")),
		preselected = presObj.optStrings("preselected", "$pCtx.presentation")?.map(Purpose::optionalFromWire).orEmpty(),
		appearance = presObj.optObject("appearance", "$pCtx.presentation"),
	)
	val operations = pObj.reqArray("operations", pCtx).mapIndexed { i, el ->
		val oCtx = "$pCtx.operations[$i]"
		val oObj = el.asReqObject(oCtx)
		V3Operation(
			id = oObj.reqString("id", oCtx),
			purpose = Purpose.fromWire(oObj.reqString("purpose", oCtx)),
			alsoServes = oObj.optStrings("alsoServes", oCtx)?.map(Purpose::fromWire),
			requires = oObj.optStrings("requires", oCtx)?.map {
				if (it == "two-step-lift") "two-step-opt-back-in" else it
			},
			service = oObj["service"]?.let { if (it is JsonNull) null else it.asReqString("$oCtx.service") },
			synthetic = oObj.reqBoolean("synthetic", oCtx),
			vendor = oObj["vendor"]?.let { if (it is JsonNull) null else it.asReqString("$oCtx.vendor") },
		)
	}
	val constraints = pObj.reqArray("constraints", pCtx).mapIndexed { i, el ->
		decodeConstraint(el.asReqObject("$pCtx.constraints[$i]"), "$pCtx.constraints[$i]")
	}
	val notices = pObj.reqArray("notices", pCtx).mapIndexed { i, el ->
		val nCtx = "$pCtx.notices[$i]"
		val nObj = el.asReqObject(nCtx)
		NoticeVersion(
			id = nObj.reqString("id", nCtx),
			version = nObj.reqString("version", nCtx),
			placement = NoticePlacement.fromWire(nObj.reqString("placement", nCtx)),
			scope = Scope.fromWire(nObj.reqString("scope", nCtx)),
			operations = nObj.reqStrings("operations", nCtx),
		)
	}
	val rights = pObj.reqArray("rights", pCtx).mapIndexed { i, el ->
		val rCtx = "$pCtx.rights[$i]"
		val rObj = el.asReqObject(rCtx)
		val titlesObj = rObj.reqObject("titles", rCtx)
		val titles = LinkedHashMap<String, String>(titlesObj.size).also { out ->
			for ((k, v) in titlesObj) out[k] = v.asReqString("$rCtx.titles.$k")
		}
		val targets = rObj.reqArray("targets", rCtx).mapIndexed { j, tEl ->
			val tCtx = "$rCtx.targets[$j]"
			val tObj = tEl.asReqObject(tCtx)
			RightTarget(
				operation = tObj.reqString("operation", tCtx),
				purpose = Purpose.fromWire(tObj.reqString("purpose", tCtx)),
				activity = Activity.fromWire(tObj.reqString("activity", tCtx)),
			)
		}
		val id = rObj.reqString("id", rCtx)
		ResolvedRight(
			id = id,
			key = id,
			pack = rObj.reqString("pack", rCtx),
			sources = emptyList(),
			activities = rObj.reqStrings("activities", rCtx).map(Activity::fromWire),
			titles = titles,
			icon = rObj.optString("icon", rCtx)?.let(RightIcon::fromWire),
			alternativeGroup = rObj.optString("alternativeGroup", rCtx),
			placement = rObj.reqStrings("placement", rCtx).map(RightPlacement::fromWire),
			scope = RightScope.fromWire(rObj.reqString("scope", rCtx)),
			twoStepOptBackIn = rObj.optBoolean("twoStepOptBackIn", rCtx)
				?: rObj.optBoolean("twoStepLift", rCtx),
			agentPermissionMayBeRequired = rObj.optBoolean("agentPermissionMayBeRequired", rCtx),
			targets = targets,
		)
	}
	val signals = pObj.reqArray("signals", pCtx).mapIndexed { i, el ->
		val sCtx = "$pCtx.signals[$i]"
		val sObj = el.asReqObject(sCtx)
		val handling = GpcHandling.fromWire(sObj.reqString("handling", sCtx))
		if (handling == GpcHandling.IGNORED) throw PolicyDecodeException("$sCtx.handling must be honored or required")
		SignalBinding(
			signal = SignalKind.fromWire(sObj.reqString("signal", sCtx)),
			activity = Activity.fromWire(sObj.reqString("activity", sCtx)),
			handling = handling,
			right = sObj.reqString("right", sCtx),
		)
	}
	val policy = V3Policy(
		adapters = decodeAdapters(pObj.optArray("adapters", pCtx), "$pCtx.adapters"),
		constraints = constraints,
		coverage = coverage,
		settings = decodeSettingsV3(
			pObj.optObject("settings", pCtx) ?: pObj.reqObject("duties", pCtx),
			"$pCtx.settings"
		),
		hash = pObj.reqString("hash", pCtx),
		notices = notices,
		operations = operations,
		presentation = presentation,
		rights = rights,
		signals = signals,
		templateSet = pObj.optString("templateSet", pCtx),
	)

	val resObj = json.reqObject("resolution", ctx)
	val rCtx = "$ctx.resolution"
	val resAgeObj = resObj.reqObject("age", rCtx)
	val resPlaceObj = resObj.reqObject("place", rCtx)
	val resolution = V3Resolution(
		age = V3ResolutionAge(
			input = decodeAgeInputLoose(resAgeObj.reqField("input", "$rCtx.age"), "$rCtx.age.input"),
			source = resAgeObj.reqString("source", "$rCtx.age"),
		),
		at = resObj.reqString("at", rCtx),
		packs = resObj.reqStrings("packs", rCtx),
		place = V3ResolutionPlace(
			source = resPlaceObj.reqString("source", "$rCtx.place"),
			territory = resPlaceObj.nullableString("territory", "$rCtx.place"),
		),
		registration = resObj.reqString("registration", rCtx),
	)

	val wObj = json.reqObject("wording", ctx)
	val wCtx = "$ctx.wording"
	val placeholders = wObj.optObject("placeholders", wCtx)?.let { phObj ->
		LinkedHashMap<String, List<String>>(phObj.size).also { out ->
			for ((k, v) in phObj) {
				val arr = v as? JsonArray ?: throw PolicyDecodeException("$wCtx.placeholders.$k must be an array")
				out[k] = arr.mapIndexed { i, e -> e.asReqString("$wCtx.placeholders.$k[$i]") }
			}
		}
	}.orEmpty()
	val rawSlots = wObj.reqArray("slots", wCtx).mapIndexed { i, el ->
		val arr = el as? JsonArray ?: throw PolicyDecodeException("$wCtx.slots[$i] must be a 4-tuple")
		if (arr.size != 4) throw PolicyDecodeException("$wCtx.slots[$i] must have 4 elements")
		V3WordingSlot(
			slot = arr[0].asReqString("$wCtx.slots[$i][0]"),
			text = arr[1].asReqString("$wCtx.slots[$i][1]"),
			locked = arr[2].asReqBoolean("$wCtx.slots[$i][2]"),
			lang = arr[3].asReqString("$wCtx.slots[$i][3]"),
		)
	}
	val presentSlotNames = rawSlots.mapTo(HashSet(rawSlots.size)) { it.slot }
	val slots = rawSlots.map { entry ->
		val mapped = when (entry.slot) {
			"confirm.lift" -> "confirm.opt-back-in"
			"confirm.lift.description" -> "confirm.opt-back-in.description"
			"confirm.lift.yes" -> "confirm.opt-back-in.yes"
			"control.lift" -> "control.opt-back-in"
			else -> null
		}
		if (mapped != null && !presentSlotNames.contains(mapped)) {
			presentSlotNames.add(mapped)
			entry.copy(slot = mapped)
		} else {
			entry
		}
	}
	val wording = V3Wording(
		default = wObj.reqString("default", wCtx),
		language = wObj.reqString("language", wCtx),
		offer = wObj.reqStrings("offer", wCtx),
		placeholders = placeholders,
		slots = slots,
		templateSet = wObj.reqString("templateSet", wCtx),
	)

	return V3InitOutput(
		schema = 3,
		ageBounds = ageBounds,
		artifact = artifact,
		envelopeInputs = envelopeInputs,
		policy = policy,
		resolution = resolution,
		serverTime = json.reqString("serverTime", ctx),
		wording = wording,
		scriptRegistry = json["scriptRegistry"],
		unclaimed = json["unclaimed"]?.let { decodeUnclaimed(it, "$ctx.unclaimed") },
		branding = json.optString("branding", ctx)?.also {
			// As the web wire reader: an unknown branding is not a readable /init.
			if (it !in BRANDING_VALUES) throw PolicyDecodeException("$ctx.branding: unknown branding \"$it\"")
		},
	)
}

/** As the web wire's `isValidUnclaimed`: an object whose `expiresAt` is an instant, else the init is invalid. */
private fun decodeUnclaimed(el: JsonElement, ctx: String): V3Unclaimed {
	val obj = el as? JsonObject ?: throw PolicyDecodeException("$ctx must be an object")
	val expiresAt = obj.reqString("expiresAt", ctx)
	// RFC 3339 with `Z` or a numeric offset, as the web's ISO timestamp check accepts.
	if (runCatching { parseIsoToEpochMs(expiresAt) }.isFailure && !RFC3339_WITH_OFFSET.matches(expiresAt)) {
		throw PolicyDecodeException("$ctx.expiresAt must be an RFC 3339 instant")
	}
	return V3Unclaimed(expiresAt)
}
/** The `branding` values `/init` may carry, `brandingValues` in `@inth/sdk-schema`. */
internal val BRANDING_VALUES: Set<String> = setOf("c15t", "inth", "consent", "none")

private val RFC3339_WITH_OFFSET = Regex("""^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?[+-]\d{2}:\d{2}$""")

internal fun encodeV3InitOutput(init: V3InitOutput): JsonObject =
	buildJsonObject {
		put("ageBounds", JsonArray(init.ageBounds.map(::JsonPrimitive)))
		put(
			"artifact",
			buildJsonObject {
				put("config", init.artifact.config)
				put("digest", init.artifact.digest)
				put("engine", init.artifact.engine)
				put("registration", init.artifact.registration?.let(::JsonPrimitive) ?: JsonNull)
				put("release", init.artifact.release)
			},
		)
		put(
			"envelopeInputs",
			buildJsonObject {
				put("adapters", encodeAdapters(init.envelopeInputs.adapters))
				put("agentOptOutRequiresSignedPermission", init.envelopeInputs.agentOptOutRequiresSignedPermission)
				put("legalLinks", buildJsonObject { for ((k, v) in init.envelopeInputs.legalLinks) put(k, v) })
				init.envelopeInputs.reaskAfter?.let { put("reaskAfter", it) }
				put(
					"services",
					JsonArray(
						init.envelopeInputs.services.map { s ->
							buildJsonObject {
								put("id", s.id)
								put("operations", JsonArray(s.operations.map(::JsonPrimitive)))
								put("purpose", s.purpose.wire)
								put(
									"vendor",
									buildJsonObject {
										put("id", s.vendor.id)
										s.vendor.legalName?.let { put("legalName", it) }
										put("name", s.vendor.name)
										s.vendor.privacyPolicyUrl?.let { put("privacyPolicyUrl", it) }
									},
								)
							}
						},
					),
				)
			},
		)
		put(
			"policy",
			buildJsonObject {
				put("adapters", encodeAdapters(init.policy.adapters))
				put("constraints", JsonArray(init.policy.constraints.map(::encodeConstraint)))
				put(
					"coverage",
					buildJsonObject {
						init.policy.coverage.entry?.let { put("entry", encodeInterval(it)) }
						put("status", init.policy.coverage.status.wire)
						put("territory", init.policy.coverage.territory?.let(::JsonPrimitive) ?: JsonNull)
					},
				)
				put("settings", encodeSettingsV3(init.policy.settings))
				put("hash", init.policy.hash)
				put(
					"notices",
					JsonArray(
						init.policy.notices.map { n ->
							buildJsonObject {
								put("id", n.id)
								put("operations", JsonArray(n.operations.map(::JsonPrimitive)))
								put("placement", n.placement.wire)
								put("scope", n.scope.wire)
								put("version", n.version)
							}
						},
					),
				)
				put(
					"operations",
					JsonArray(
						init.policy.operations.map { o ->
							buildJsonObject {
								o.alsoServes?.let { put("alsoServes", JsonArray(it.map { p -> JsonPrimitive(p.wire) })) }
								put("id", o.id)
								put("purpose", o.purpose.wire)
								o.requires?.let { put("requires", JsonArray(it.map(::JsonPrimitive))) }
								put("service", o.service?.let(::JsonPrimitive) ?: JsonNull)
								put("synthetic", o.synthetic)
								put("vendor", o.vendor?.let(::JsonPrimitive) ?: JsonNull)
							}
						},
					),
				)
				put(
					"presentation",
					buildJsonObject {
						init.policy.presentation.appearance?.let { put("appearance", it) }
						put("block", init.policy.presentation.block)
						put("close", init.policy.presentation.close)
						put("container", encodeContainer(init.policy.presentation.container))
						put("edgeStyle", init.policy.presentation.edgeStyle.wire)
						put("preselected", JsonArray(init.policy.presentation.preselected.map { JsonPrimitive(it.wire) }))
					},
				)
				put(
					"rights",
					JsonArray(
						init.policy.rights.map { r ->
							buildJsonObject {
								put("activities", JsonArray(r.activities.map { JsonPrimitive(it.wire) }))
								r.agentPermissionMayBeRequired?.let { put("agentPermissionMayBeRequired", it) }
								r.alternativeGroup?.let { put("alternativeGroup", it) }
								r.icon?.let { put("icon", it.wire) }
								put("id", r.id)
								put("pack", r.pack)
								put("placement", JsonArray(r.placement.map { JsonPrimitive(it.wire) }))
								put("scope", r.scope.wire)
								put(
									"targets",
									JsonArray(
										r.targets.map { t ->
											buildJsonObject {
												put("activity", t.activity.wire)
												put("operation", t.operation)
												put("purpose", t.purpose.wire)
											}
										},
									),
								)
								put("titles", buildJsonObject { for ((k, v) in r.titles) put(k, v) })
								r.twoStepOptBackIn?.let { put("twoStepOptBackIn", it) }
							}
						},
					),
				)
				put(
					"signals",
					JsonArray(
						init.policy.signals.map { s ->
							buildJsonObject {
								put("activity", s.activity.wire)
								put("handling", s.handling.wire)
								put("right", s.right)
								put("signal", s.signal.wire)
							}
						},
					),
				)
				init.policy.templateSet?.let { put("templateSet", it) }
			},
		)
		put(
			"resolution",
			buildJsonObject {
				put(
					"age",
					buildJsonObject {
						put("input", encodeAgeInput(init.resolution.age.input))
						put("source", init.resolution.age.source)
					},
				)
				put("at", init.resolution.at)
				put("packs", JsonArray(init.resolution.packs.map(::JsonPrimitive)))
				put(
					"place",
					buildJsonObject {
						put("source", init.resolution.place.source)
						put("territory", init.resolution.place.territory?.let(::JsonPrimitive) ?: JsonNull)
					},
				)
				put("registration", init.resolution.registration)
			},
		)
		put("schema", 3)
		init.scriptRegistry?.let { put("scriptRegistry", it) }
		init.branding?.let { put("branding", it) }
		put("serverTime", init.serverTime)
		init.unclaimed?.let { put("unclaimed", buildJsonObject { put("expiresAt", it.expiresAt) }) }
		put(
			"wording",
			buildJsonObject {
				put("default", init.wording.default)
				put("language", init.wording.language)
				put("offer", JsonArray(init.wording.offer.map(::JsonPrimitive)))
				put(
					"placeholders",
					buildJsonObject {
						for ((k, v) in init.wording.placeholders) put(k, JsonArray(v.map(::JsonPrimitive)))
					},
				)
				put(
					"slots",
					JsonArray(
						init.wording.slots.map { s ->
							JsonArray(
								listOf(
									JsonPrimitive(s.slot),
									JsonPrimitive(s.text),
									JsonPrimitive(s.locked),
									JsonPrimitive(s.lang),
								),
							)
						},
					),
				)
				put("templateSet", init.wording.templateSet)
			},
		)
	}

private fun decodeStateAdapterList(arr: JsonArray?, ctx: String): List<V3StateAdapterRecord> =
	arr?.mapIndexed { i, el ->
		val aCtx = "$ctx[$i]"
		val obj = el.asReqObject(aCtx)
		V3StateAdapterRecord(
			kind = AdapterKind.fromWire(obj.reqString("kind", aCtx)),
			version = reqAdapterVersion(obj, aCtx),
			nativeInput = obj.nullableString("nativeInput", aCtx),
			output = obj.reqString("output", aCtx),
		)
	}.orEmpty()

private fun encodeStateAdapterList(list: List<V3StateAdapterRecord>): JsonArray =
	JsonArray(
		list.map { r ->
			buildJsonObject {
				put("kind", r.kind.wire)
				put("nativeInput", r.nativeInput?.let(::JsonPrimitive) ?: JsonNull)
				put("output", r.output)
				put("version", r.version)
			}
		},
	)

internal fun decodeV3State(json: JsonObject): V3State {
	val ctx = "v3State"
	val adaptersObj = json.optObject("adapters", ctx)
	val adapters = V3StateAdapters(
		device = decodeStateAdapterList(adaptersObj?.optArray("device", "$ctx.adapters"), "$ctx.adapters.device"),
		knownPerson = decodeStateAdapterList(adaptersObj?.optArray("known-person", "$ctx.adapters"), "$ctx.adapters.known-person"),
	)
	val revObj = json.reqObject("revisions", ctx)
	return V3State(
		adapters = adapters,
		grants = json.reqArray("grants", ctx).mapIndexed { i, el ->
			val gCtx = "$ctx.grants[$i]"
			val o = el.asReqObject(gCtx)
			V3StateGrant(
				operation = o.reqString("operation", gCtx),
				purpose = Purpose.fromWire(o.reqString("purpose", gCtx)),
				activity = o.optString("activity", gCtx)?.let(Activity::fromWire),
				actor = GrantBy.fromWire(o.reqString("actor", gCtx)),
				scope = Scope.fromWire(o.reqString("scope", gCtx)),
				at = o.reqString("at", gCtx),
				eventId = o.reqString("eventId", gCtx),
				requestId = o.reqString("requestId", gCtx),
				seq = o.reqInt("seq", gCtx),
				legacy = o.reqBoolean("legacy", gCtx),
			)
		},
		notices = json.reqArray("notices", ctx).mapIndexed { i, el ->
			val nCtx = "$ctx.notices[$i]"
			val o = el.asReqObject(nCtx)
			V3StateNotice(
				version = o.reqString("version", nCtx),
				scope = Scope.fromWire(o.reqString("scope", nCtx)),
				deliveredAt = o.reqString("deliveredAt", nCtx),
				via = o.reqString("via", nCtx),
			)
		},
		objections = json.reqArray("objections", ctx).mapIndexed { i, el ->
			val oCtx = "$ctx.objections[$i]"
			val o = el.asReqObject(oCtx)
			V3StateObjection(
				target = o.reqString("target", oCtx),
				scope = Scope.fromWire(o.reqString("scope", oCtx)),
				at = o.reqString("at", oCtx),
				eventId = o.reqString("eventId", oCtx),
				requestId = o.reqString("requestId", oCtx),
				seq = o.reqInt("seq", oCtx),
			)
		},
		pendingOptBackIns = json.reqArray("pendingOptBackIns", ctx).mapIndexed { i, el ->
			val pCtx = "$ctx.pendingOptBackIns[$i]"
			val o = el.asReqObject(pCtx)
			V3StatePendingOptBackIn(
				right = o.reqString("right", pCtx),
				scope = Scope.fromWire(o.reqString("scope", pCtx)),
				requestId = o.reqString("requestId", pCtx),
				expiresAt = o.reqString("expiresAt", pCtx),
			)
		},
		refusals = json.reqArray("refusals", ctx).mapIndexed { i, el ->
			val rCtx = "$ctx.refusals[$i]"
			val o = el.asReqObject(rCtx)
			V3StateRefusal(
				operation = o.reqString("operation", rCtx),
				purpose = Purpose.fromWire(o.reqString("purpose", rCtx)),
				activity = o.optString("activity", rCtx)?.let(Activity::fromWire),
				scope = Scope.fromWire(o.reqString("scope", rCtx)),
				at = o.reqString("at", rCtx),
				eventId = o.reqString("eventId", rCtx),
				requestId = o.reqString("requestId", rCtx),
				seq = o.reqInt("seq", rCtx),
				migratedVendorDenial = o.reqBoolean("migratedVendorDenial", rCtx),
			)
		},
		revision = json.reqString("revision", ctx),
		revisions = ScopeRevisions(
			device = revObj.reqString("device", "$ctx.revisions"),
			knownPerson = revObj.reqString("known-person", "$ctx.revisions"),
		),
		rights = json.reqArray("rights", ctx).mapIndexed { i, el ->
			val rCtx = "$ctx.rights[$i]"
			val o = el.asReqObject(rCtx)
			V3StateRight(
				right = o.reqString("right", rCtx),
				scope = Scope.fromWire(o.reqString("scope", rCtx)),
				exercisedAt = o.reqString("exercisedAt", rCtx),
				eventId = o.reqString("eventId", rCtx),
				requestId = o.reqString("requestId", rCtx),
				seq = o.reqInt("seq", rCtx),
			)
		},
		signals = json.reqArray("signals", ctx).mapIndexed { i, el ->
			val sCtx = "$ctx.signals[$i]"
			val o = el.asReqObject(sCtx)
			V3StateSignal(
				signal = SignalKind.fromWire(o.reqString("signal", sCtx)),
				activity = Activity.fromWire(o.reqString("activity", sCtx)),
				right = o.reqString("right", sCtx),
				scope = Scope.fromWire(o.reqString("scope", sCtx)),
				firstSeenAt = o.reqString("firstSeenAt", sCtx),
				optedBackInAt = o.nullableString("optedBackInAt", sCtx),
				optedBackInRevision = o.nullableString("optedBackInRevision", sCtx),
				requestId = o.reqString("requestId", sCtx),
				seq = o.reqInt("seq", sCtx),
				status = o.reqString("status", sCtx),
			)
		},
	)
}

internal fun encodeV3State(s: V3State): JsonObject =
	buildJsonObject {
		put(
			"adapters",
			buildJsonObject {
				put("device", encodeStateAdapterList(s.adapters.device))
				put("known-person", encodeStateAdapterList(s.adapters.knownPerson))
			},
		)
		put(
			"grants",
			JsonArray(
				s.grants.map { g ->
					buildJsonObject {
						g.activity?.let { put("activity", it.wire) }
						put("actor", g.actor.wire)
						put("at", g.at)
						put("eventId", g.eventId)
						put("legacy", g.legacy)
						put("operation", g.operation)
						put("purpose", g.purpose.wire)
						put("requestId", g.requestId)
						put("scope", g.scope.wire)
						put("seq", g.seq)
					}
				},
			),
		)
		put(
			"notices",
			JsonArray(
				s.notices.map { n ->
					buildJsonObject {
						put("deliveredAt", n.deliveredAt)
						put("scope", n.scope.wire)
						put("version", n.version)
						put("via", n.via)
					}
				},
			),
		)
		put(
			"objections",
			JsonArray(
				s.objections.map { o ->
					buildJsonObject {
						put("at", o.at)
						put("eventId", o.eventId)
						put("requestId", o.requestId)
						put("scope", o.scope.wire)
						put("seq", o.seq)
						put("target", o.target)
					}
				},
			),
		)
		put(
			"pendingOptBackIns",
			JsonArray(
				s.pendingOptBackIns.map { p ->
					buildJsonObject {
						put("expiresAt", p.expiresAt)
						put("requestId", p.requestId)
						put("right", p.right)
						put("scope", p.scope.wire)
					}
				},
			),
		)
		put(
			"refusals",
			JsonArray(
				s.refusals.map { r ->
					buildJsonObject {
						r.activity?.let { put("activity", it.wire) }
						put("at", r.at)
						put("eventId", r.eventId)
						put("migratedVendorDenial", r.migratedVendorDenial)
						put("operation", r.operation)
						put("purpose", r.purpose.wire)
						put("requestId", r.requestId)
						put("scope", r.scope.wire)
						put("seq", r.seq)
					}
				},
			),
		)
		put("revision", s.revision)
		put(
			"revisions",
			buildJsonObject {
				put("device", s.revisions.device)
				put("known-person", s.revisions.knownPerson)
			},
		)
		put(
			"rights",
			JsonArray(
				s.rights.map { r ->
					buildJsonObject {
						put("eventId", r.eventId)
						put("exercisedAt", r.exercisedAt)
						put("requestId", r.requestId)
						put("right", r.right)
						put("scope", r.scope.wire)
						put("seq", r.seq)
					}
				},
			),
		)
		put(
			"signals",
			JsonArray(
				s.signals.map { sig ->
					buildJsonObject {
						put("activity", sig.activity.wire)
						put("firstSeenAt", sig.firstSeenAt)
						put("optedBackInAt", sig.optedBackInAt?.let(::JsonPrimitive) ?: JsonNull)
						put("optedBackInRevision", sig.optedBackInRevision?.let(::JsonPrimitive) ?: JsonNull)
						put("requestId", sig.requestId)
						put("right", sig.right)
						put("scope", sig.scope.wire)
						put("seq", sig.seq)
						put("signal", sig.signal.wire)
						put("status", sig.status)
					}
				},
			),
		)
	}

internal fun encodeActorInfo(actor: ActorInfo): JsonObject =
	buildJsonObject {
		actor.authorization?.let { a ->
			put(
				"authorization",
				buildJsonObject {
					put("kind", a.kind.wire)
					put("ref", a.ref)
				},
			)
		}
		actor.confirmedBy?.let { put("confirmedBy", it.wire) }
		actor.preparedBy?.let { put("preparedBy", it.wire) }
		put("type", actor.type.wire)
	}

internal fun decodeActorInfo(obj: JsonObject, ctx: String): ActorInfo =
	ActorInfo(
		type = ActorType.fromWire(obj.reqString("type", ctx)),
		preparedBy = obj.optString("preparedBy", ctx)?.let(PreparedBy::fromWire),
		confirmedBy = obj.optString("confirmedBy", ctx)?.let(ConfirmedBy::fromWire),
		authorization = obj.optObject("authorization", ctx)?.let { a ->
			Authorization(
				kind = AuthorizationKind.fromWire(a.reqString("kind", "$ctx.authorization")),
				ref = a.reqString("ref", "$ctx.authorization"),
			)
		},
	)

internal fun encodeV3WireCommand(cmd: V3WireCommand): JsonObject =
	buildJsonObject {
		put("action", cmd.action.wire)
		put("actor", encodeActorInfo(cmd.actor))
		cmd.adapters?.let { list ->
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
		cmd.bindings?.let { list ->
			put(
				"bindings",
				JsonArray(
					list.map { b ->
						buildJsonObject {
							put("activity", b.activity.wire)
							put("right", b.right)
						}
					},
				),
			)
		}
		cmd.control?.let { put("control", it) }
		cmd.decisions?.let { list ->
			put(
				"decisions",
				JsonArray(
					list.map { d ->
						buildJsonObject {
							d.activity?.let { put("activity", it.wire) }
							put("constraintSources", JsonArray(d.constraintSources.map(::JsonPrimitive)))
							put("operation", d.operation)
							put("purpose", d.purpose.wire)
							put("value", d.value)
						}
					},
				),
			)
		}
		cmd.envelope?.let { put("envelope", it) }
		put("expectedRevision", cmd.expectedRevision)
		put("idempotencyKey", cmd.idempotencyKey)
		put("kind", cmd.kind.wire)
		cmd.notice?.let { put("notice", it) }
		put("occurredAt", cmd.occurredAt)
		put("requestId", cmd.requestId)
		cmd.right?.let { put("right", it) }
		put("scope", cmd.scope.wire)
		cmd.signal?.let { put("signal", it.wire) }
		cmd.source?.let { put("source", it.wire) }
		cmd.step?.let { put("step", it) }
		put("target", cmd.target)
		cmd.viewRevision?.let { put("viewRevision", it) }
		cmd.wording?.let { w ->
			put(
				"wording",
				buildJsonObject {
					put(
						"codeLabels",
						JsonArray(
							w.codeLabels.map { lbl ->
								buildJsonObject {
									lbl.nfc?.let { put("nfc", it) }
									put("slot", lbl.slot)
									put("source", lbl.source)
									put("text", lbl.text?.let(::JsonPrimitive) ?: JsonNull)
								}
							},
						),
					)
					put("language", w.language)
					put("slots", JsonArray(w.slots.map(::JsonPrimitive)))
					put("templateSet", w.templateSet)
					put(
						"variables",
						buildJsonObject {
							for ((k, v) in w.variables) {
								put(
									k,
									when (v) {
										is V3WordingVariable.Text -> buildJsonObject {
											put("kind", "text")
											put("value", v.value)
										}
										is V3WordingVariable.Count -> buildJsonObject {
											put("kind", "count")
											put("plural", v.plural)
											put("value", v.value)
										}
										is V3WordingVariable.Date -> buildJsonObject {
											put("formatted", v.formatted)
											put("kind", "date")
											put("value", v.value)
										}
									},
								)
							}
						},
					)
				},
			)
		}
	}

internal fun decodeV3WireCommand(obj: JsonObject): V3WireCommand {
	val ctx = "command"
	val decisions = obj.optArray("decisions", ctx)?.mapIndexed { i, el ->
		val dCtx = "$ctx.decisions[$i]"
		val d = el.asReqObject(dCtx)
		V3Decision(
			operation = d.reqString("operation", dCtx),
			purpose = Purpose.fromWire(d.reqString("purpose", dCtx)),
			value = d.reqBoolean("value", dCtx),
			constraintSources = d.reqStrings("constraintSources", dCtx),
			activity = d.optString("activity", dCtx)?.let(Activity::fromWire),
		)
	}
	val bindings = obj.optArray("bindings", ctx)?.mapIndexed { i, el ->
		val bCtx = "$ctx.bindings[$i]"
		val b = el.asReqObject(bCtx)
		SignalTargetBinding(
			activity = Activity.fromWire(b.reqString("activity", bCtx)),
			right = b.reqString("right", bCtx),
		)
	}
	val adapters = obj.optArray("adapters", ctx)?.mapIndexed { i, el ->
		val aCtx = "$ctx.adapters[$i]"
		val a = el.asReqObject(aCtx)
		ActAdapterRecord(
			kind = AdapterKind.fromWire(a.reqString("kind", aCtx)),
			version = reqAdapterVersion(a, aCtx),
			nativeInput = a.nullableString("nativeInput", aCtx),
			output = a.reqString("output", aCtx),
		)
	}
	val wording = obj.optObject("wording", ctx)?.let { wObj ->
		val wCtx = "$ctx.wording"
		val labels = wObj.reqArray("codeLabels", wCtx).mapIndexed { i, el ->
			val lCtx = "$wCtx.codeLabels[$i]"
			val l = el.asReqObject(lCtx)
			V3CodeLabel(
				slot = l.reqString("slot", lCtx),
				text = l.nullableString("text", lCtx),
				source = l.reqString("source", lCtx),
				nfc = l.optBoolean("nfc", lCtx),
			)
		}
		val varsObj = wObj.reqObject("variables", wCtx)
		val vars = LinkedHashMap<String, V3WordingVariable>(varsObj.size)
		for ((k, el) in varsObj) {
			val vCtx = "$wCtx.variables.$k"
			val vObj = el.asReqObject(vCtx)
			vars[k] = when (val kind = vObj.reqString("kind", vCtx)) {
				"text" -> V3WordingVariable.Text(vObj.reqString("value", vCtx))
				"count" -> {
					val num = (vObj.reqField("value", vCtx) as? JsonPrimitive)?.doubleOrNull
						?: throw PolicyDecodeException("$vCtx.value must be a number")
					V3WordingVariable.Count(value = num, plural = vObj.reqString("plural", vCtx))
				}
				"date" -> V3WordingVariable.Date(
					value = vObj.reqString("value", vCtx),
					formatted = vObj.reqString("formatted", vCtx),
				)
				else -> throw PolicyDecodeException("$vCtx: unknown variable kind '$kind'")
			}
		}
		V3CommandWording(
			codeLabels = labels,
			language = wObj.reqString("language", wCtx),
			slots = wObj.reqStrings("slots", wCtx),
			templateSet = wObj.reqString("templateSet", wCtx),
			variables = vars,
		)
	}
	return V3WireCommand(
		kind = V3CommandKind.fromWire(obj.reqString("kind", ctx)),
		action = Action.fromWire(obj.reqString("action", ctx)),
		target = obj.reqString("target", ctx),
		scope = Scope.fromWire(obj.reqString("scope", ctx)),
		idempotencyKey = obj.reqString("idempotencyKey", ctx),
		requestId = obj.reqString("requestId", ctx),
		expectedRevision = obj.reqString("expectedRevision", ctx),
		occurredAt = obj.reqString("occurredAt", ctx),
		actor = decodeActorInfo(obj.reqObject("actor", ctx), "$ctx.actor"),
		source = obj.optString("source", ctx)?.let(ActSource::fromWire),
		control = obj.optString("control", ctx),
		envelope = obj.optString("envelope", ctx),
		viewRevision = obj.optString("viewRevision", ctx),
		decisions = decisions,
		wording = wording,
		notice = obj.optString("notice", ctx),
		right = obj.optString("right", ctx),
		step = obj.optInt("step", ctx),
		signal = obj.optString("signal", ctx)?.let(SignalKind::fromWire),
		bindings = bindings,
		adapters = adapters,
	)
}

internal fun encodeV3CommandBatch(batch: V3CommandBatch): JsonObject =
	buildJsonObject {
		put("commands", JsonArray(batch.commands.map(::encodeV3WireCommand)))
		batch.envelopeBody?.let { put("envelopeBody", it) }
		batch.experiment?.let { put("experiment", it.toJsonElement()) }
		batch.identityToken?.let { put("identityToken", it) }
		put("observedSignals", JsonArray(batch.observedSignals.map { JsonPrimitive(it.wire) }))
		put("property", batch.property?.let(::JsonPrimitive) ?: JsonNull)
		put("sdk", batch.sdk)
		put(
			"shown",
			buildJsonObject {
				put("age", batch.shown.age)
				put("artifact", batch.shown.artifact)
				put("language", batch.shown.language)
				put("pending", JsonArray(batch.shown.pending.map(::JsonPrimitive)))
				put("policy", batch.shown.policy)
				put(
					"revisions",
					buildJsonObject {
						put("device", batch.shown.revisions.device)
						put("known-person", batch.shown.revisions.knownPerson)
					},
				)
				put("territory", batch.shown.territory?.let(::JsonPrimitive) ?: JsonNull)
			},
		)
		put("subjectId", batch.subjectId)
	}

internal fun encodeV3ImpressionRequest(request: V3ImpressionRequest): JsonObject =
	buildJsonObject {
		put("experiment", request.experiment.toJsonElement())
		request.journey?.let { j ->
			put(
				"journey",
				buildJsonObject {
					put("id", j.id)
					put("scope", j.scope)
				},
			)
		}
		put("property", request.property?.let(::JsonPrimitive) ?: JsonNull)
		request.sdk?.takeIf { it.isNotEmpty() }?.let { put("sdk", it) }
		put(
			"shown",
			buildJsonObject {
				put("age", request.shown.age)
				put("artifact", request.shown.artifact)
				put("language", request.shown.language)
				put("policy", request.shown.policy)
				put("territory", request.shown.territory?.let(::JsonPrimitive) ?: JsonNull)
			},
		)
		put("subjectId", request.subjectId)
	}

internal fun decodeV3CommandsResponse(json: JsonObject): V3CommandsResponse {
	val ctx = "commandsResponse"
	val results = json.reqArray("results", ctx).mapIndexed { i, el ->
		val rCtx = "$ctx.results[$i]"
		val obj = el.asReqObject(rCtx)
		val status = obj.reqString("status", rCtx)
		val idempotencyKey = obj.reqString("idempotencyKey", rCtx)
		if (status == "refused") {
			V3CommandResult.Refused(
				idempotencyKey = idempotencyKey,
				code = obj.reqString("code", rCtx),
			)
		} else {
			V3CommandResult.Recorded(
				idempotencyKey = idempotencyKey,
				status = status,
				effective = obj.reqBoolean("effective", rCtx),
				eventId = obj.reqString("eventId", rCtx),
				resultingRevision = obj.reqString("resultingRevision", rCtx),
				verification = obj.reqString("verification", rCtx),
				receipt = obj["receipt"]?.let { if (it is JsonNull) null else it.asReqString("$rCtx.receipt") },
				verificationReason = obj["verificationReason"]?.let { if (it is JsonNull) null else it.asReqString("$rCtx.verificationReason") },
			)
		}
	}
	val state = decodeV3State(json.reqObject("state", ctx))
	val currentArtifact = json.optString("currentArtifact", ctx)
	return V3CommandsResponse(results = results, state = state, currentArtifact = currentArtifact)
}
