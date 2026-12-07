package com.inth.core.policies

import kotlinx.serialization.json.JsonObject

/**
 * Thrown when decoding a resolved policy, session state, act, or related wire payload
 * encounters a missing field, wrong JSON type, or unknown enum/variant value.
 */
public class PolicyDecodeException(message: String) : IllegalArgumentException(message)

/** Engine version string emitted in envelopes and checked against golden vectors. */
internal const val ENGINE_VERSION: String = "0.0.0+e1"

/** Reserved notice ID for the settings-link notice (outside qualified row IDs). */
internal const val SETTINGS_LINK_NOTICE: String = "@settings-link"

/** Reserved fallback ID for the notice at collection when no row names one. */
internal const val NOTICE_AT_COLLECTION_ID: String = "notice-at-collection"

/** Root revision before any effective act in a scope. */
internal const val ROOT_REVISION: String = "root"

/** Consent purpose categories defined by the policy engine vocabulary. */
public enum class Purpose(public val wire: String) {
	NECESSARY("necessary"),
	FUNCTIONALITY("functionality"),
	EXPERIENCE("experience"),
	ANALYTICS("analytics"),
	MARKETING("marketing");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Purpose =
			byWire[value] ?: throw PolicyDecodeException("Unknown purpose: $value")

		fun fromWireOrNull(value: String): Purpose? = byWire[value]

		fun optionalFromWire(value: String): Purpose {
			val purpose = fromWire(value)
			if (purpose == NECESSARY) {
				throw PolicyDecodeException("Purpose 'necessary' is not an optional purpose")
			}
			return purpose
		}
	}
}

/** Regulated activities classified by policies. */
public enum class Activity(public val wire: String) {
	DEVICE_ACCESS("device-access"),
	PROCESSING("processing"),
	SALE("sale"),
	SHARE("share"),
	TARGETED_ADS("targeted-ads"),
	PROFILING("profiling"),
	SENSITIVE_USE("sensitive-use");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Activity =
			byWire[value] ?: throw PolicyDecodeException("Unknown activity: $value")
	}
}

/** Legal requirement level on a resolved constraint. */
public enum class Requirement(public val wire: String) {
	EXEMPT("exempt"),
	NOTICE("notice"),
	CAN_OBJECT("can-object"),
	OPT_OUT("opt-out"),
	CONSENT("consent"),
	PROHIBITED("prohibited");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Requirement =
			if (value == "objectable") CAN_OBJECT
			else byWire[value] ?: throw PolicyDecodeException("Unknown requirement: $value")
	}
}

/** Who may satisfy a consent constraint. */
public enum class Actor(public val wire: String) {
	PERSON("person"),
	GUARDIAN("guardian"),
	SELF("self");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Actor =
			byWire[value] ?: throw PolicyDecodeException("Unknown actor: $value")
	}
}

/** Storage and authority scope of a decision or notice. */
public enum class Scope(public val wire: String) {
	DEVICE("device"),
	KNOWN_PERSON("known-person");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Scope =
			byWire[value] ?: throw PolicyDecodeException("Unknown scope: $value")
	}
}

/** External consent framework adapter kinds supported by the engine. */
public enum class AdapterKind(public val wire: String) {
	GOOGLE_CONSENT_MODE("google-consent-mode"),
	IAB_GPP("iab-gpp"),
	IAB_TCF("iab-tcf");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): AdapterKind =
			byWire[value] ?: throw PolicyDecodeException("Unknown adapter kind: $value")
	}
}

/** Privacy signal kinds understood by the engine. */
public enum class SignalKind(public val wire: String) {
	GPC("gpc");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): SignalKind =
			byWire[value] ?: throw PolicyDecodeException("Unknown signal: $value")
	}
}

/** Scopes a privacy right applies to. */
public enum class RightScope(public val wire: String) {
	DEVICE("device"),
	KNOWN_PERSON("known-person"),
	BOTH("both");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): RightScope =
			byWire[value] ?: throw PolicyDecodeException("Unknown right scope: $value")
	}
}

/** Where a right link may be placed in the UI. */
public enum class RightPlacement(public val wire: String) {
	PERSISTENT_LINK("persistent-link"),
	SETTINGS("settings"),
	FIRST_LAYER("first-layer");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): RightPlacement =
			byWire[value] ?: throw PolicyDecodeException("Unknown right placement: $value")
	}
}

/** Statutory icon associated with a right link. */
public enum class RightIcon(public val wire: String) {
	CA_PRIVACY_OPTIONS("ca-privacy-options");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): RightIcon =
			byWire[value] ?: throw PolicyDecodeException("Unknown right icon: $value")
	}
}

/** Placement of a resolved notice version. */
public enum class NoticePlacement(public val wire: String) {
	FIRST_LAYER("first-layer"),
	PERSISTENT_LINK("persistent-link");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): NoticePlacement =
			byWire[value] ?: throw PolicyDecodeException("Unknown notice placement: $value")
	}
}

/** Territory coverage lookup outcome in a resolved policy. */
public enum class CoverageKind(public val wire: String) {
	ACTIVE("active"),
	EXPIRED("expired"),
	FALLBACK("fallback"),
	UNKNOWN("unknown");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): CoverageKind =
			byWire[value] ?: throw PolicyDecodeException("Unknown coverage status: $value")
	}
}

/** Card container position. */
public enum class CardPosition(public val wire: String) {
	START("start"),
	END("end"),
	CENTER("center");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): CardPosition =
			byWire[value] ?: throw PolicyDecodeException("Unknown card position: $value")
	}
}

/** Banner container viewport edge. */
public enum class BannerEdge(public val wire: String) {
	TOP("top"),
	BOTTOM("bottom");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): BannerEdge =
			byWire[value] ?: throw PolicyDecodeException("Unknown banner edge: $value")
	}
}

/** Drawer container viewport side. */
public enum class DrawerSide(public val wire: String) {
	TOP("top"),
	BOTTOM("bottom"),
	START("start"),
	END("end");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): DrawerSide =
			byWire[value] ?: throw PolicyDecodeException("Unknown drawer side: $value")
	}
}

/** Visual edge treatment of a prompt container. */
public enum class EdgeStyle(public val wire: String) {
	INSET("inset"),
	FLUSH("flush");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): EdgeStyle =
			byWire[value] ?: throw PolicyDecodeException("Unknown edge style: $value")
	}
}

/** First-layer UI mode required or computed for an envelope. */
public enum class FirstLayer(public val wire: String) {
	NONE("none"),
	NOTICE("notice"),
	CHOICE("choice");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): FirstLayer =
			byWire[value] ?: throw PolicyDecodeException("Unknown first layer: $value")
	}
}

/** Binary permission mode used for `preselected` and `pageBlocking` settings. */
public enum class AllowMode(public val wire: String) {
	FORBIDDEN("forbidden"),
	ALLOWED("allowed");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): AllowMode =
			byWire[value] ?: throw PolicyDecodeException("Unknown allow mode: $value")
	}
}

/** Effect of closing or continuing past a first-layer prompt. */
public enum class DismissAction(public val wire: String) {
	NOTHING("nothing"),
	REFUSE("refuse");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): DismissAction =
			byWire[value] ?: throw PolicyDecodeException("Unknown dismiss action: $value")
	}
}

/** Layer where objection switches appear. */
public enum class ObjectionPlacement(public val wire: String) {
	SETTINGS("settings"),
	FIRST_LAYER("first-layer");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): ObjectionPlacement =
			byWire[value] ?: throw PolicyDecodeException("Unknown objection placement: $value")
	}
}

/** Vendor disclosure and choice granularity duty. */
public enum class VendorsMode(public val wire: String) {
	NONE("none"),
	NAMED("named"),
	CHOICE("choice");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): VendorsMode =
			byWire[value] ?: throw PolicyDecodeException("Unknown vendors mode: $value")
	}
}

/** Consent record fields a duty may forbid storing. */
public enum class RecordField(public val wire: String) {
	IP_ADDRESS("ipAddress"),
	USER_AGENT("userAgent");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): RecordField =
			byWire[value] ?: throw PolicyDecodeException("Unknown record field: $value")
	}
}

/** Whether consent records must capture language. */
public enum class RecordLanguageMode(public val wire: String) {
	REQUIRED("required"),
	OPTIONAL("optional");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): RecordLanguageMode =
			byWire[value] ?: throw PolicyDecodeException("Unknown record language mode: $value")
	}
}

/** How Global Privacy Control signals are handled for an activity. */
public enum class GpcHandling(public val wire: String) {
	IGNORED("ignored"),
	HONORED("honored"),
	REQUIRED("required");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): GpcHandling =
			byWire[value] ?: throw PolicyDecodeException("Unknown GPC handling: $value")
	}
}

/** Whether autonomous agents may grant consent without person confirmation. */
public enum class AgentsGrantMode(public val wire: String) {
	NEEDS_PERSON("needs-person"),
	ALLOWED("allowed");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): AgentsGrantMode =
			byWire[value] ?: throw PolicyDecodeException("Unknown agentsGrant mode: $value")
	}
}

/** Prompt container layout selected by project presentation rules. */
public sealed class Container {
	/** Floating card positioned in a bottom corner or the center. */
	public data class Card(val position: CardPosition) : Container()

	/** Edge-anchored horizontal banner. */
	public data class Banner(val edge: BannerEdge) : Container()

	/** Slide-in drawer attached to a viewport side. */
	public data class Drawer(val side: DrawerSide) : Container()
}

/** Visitor age input or normalized age cell. */
public sealed class AgeInput {
	/** Age is unknown. */
	public data object Unknown : AgeInput()

	/** Half-open whole-year age range `[atLeast, below)`. */
	public data class Range(
		val atLeast: Int? = null,
		val below: Int? = null,
	) : AgeInput()
}

/** Half-open instant interval `[from, until)`. */
public data class Interval(
	val from: String,
	val until: String? = null,
)

/** Territory coverage resolution metadata. */
public data class CoverageStatus(
	val territory: String?,
	val status: CoverageKind,
	val entry: Interval? = null,
)

/** Input and normalized age values bound to a resolved policy. */
public data class ResolvedAge(
	val input: AgeInput,
	val normalised: AgeInput,
)

/** One GPC handling duty entry. */
public data class GpcSetting(
	val activity: Activity,
	val handling: GpcHandling,
)

/** Localized title and summary for a policy row. */
public data class DisplayEntry(
	val title: String,
	val summary: String,
)

/** Merged settings on a resolved policy. */
public data class ResolvedSettings(
	val firstLayerFloor: FirstLayer? = null,
	val rejectOnFirstLayer: Boolean? = null,
	val equalProminence: Boolean? = null,
	val preselected: AllowMode? = null,
	val pageBlocking: AllowMode? = null,
	val onClose: DismissAction? = null,
	val onContinue: DismissAction? = null,
	val objectionPlacement: ObjectionPlacement? = null,
	val noticeAtCollection: Boolean? = null,
	val vendors: VendorsMode? = null,
	val languagesOffer: List<String>? = null,
	val languageDefault: String? = null,
	val consentMax: List<String>? = null,
	val refusalMin: List<String>? = null,
	val noticeRepeat: List<String>? = null,
	val recordRetentionMin: List<String>? = null,
	val recordRetentionMax: List<String>? = null,
	val recordFieldsForbidden: List<RecordField>? = null,
	val recordLanguage: RecordLanguageMode? = null,
	val gpc: List<GpcSetting>? = null,
	val signalStatus: Boolean? = null,
	val agentsGrant: AgentsGrantMode? = null,
	val unknownAgeAs: Int? = null,
	val invalidateGrantsBefore: Map<Purpose, String>? = null,
)

/** One operation (site base, site declared, or synthetic purpose) in a resolved policy. */
public data class ResolvedOperation(
	val key: String,
	val service: String?,
	val vendor: String?,
	val purposes: List<Purpose>,
	val synthetic: Boolean,
	val activitiesByPack: Map<String, List<Activity>>,
	val requires: List<String>? = null,
)

/** One emitted legal constraint on an operation. */
public data class Constraint(
	val operation: String,
	val purpose: Purpose,
	val activity: Activity,
	val requirement: Requirement,
	val grantBy: Actor,
	val separate: Boolean,
	val pack: String,
	val sources: List<String>,
)

/** One `(operation, purpose, activity)` target governed by a privacy right. */
public data class RightTarget(
	val operation: String,
	val purpose: Purpose,
	val activity: Activity,
)

/** One resolved privacy right offered to the visitor. */
public data class ResolvedRight(
	val id: String,
	val key: String,
	val pack: String,
	val sources: List<String>,
	val effective: Interval? = null,
	val display: Map<String, DisplayEntry>? = null,
	val activities: List<Activity>,
	val titles: Map<String, String>,
	val icon: RightIcon? = null,
	val alternativeGroup: String? = null,
	val placement: List<RightPlacement>,
	val scope: RightScope,
	val twoStepOptBackIn: Boolean? = null,
	val agentPermissionMayBeRequired: Boolean? = null,
	val targets: List<RightTarget>,
)

/** Binding from a GPC-covered activity to the right it exercises. */
public data class SignalBinding(
	val signal: SignalKind = SignalKind.GPC,
	val activity: Activity,
	val handling: GpcHandling,
	val right: String,
)

/** One notice version resolved for a scope and set of disclosed operations. */
public data class NoticeVersion(
	val id: String,
	val version: String,
	val placement: NoticePlacement,
	val scope: Scope,
	val operations: List<String>,
)

/** One external framework adapter resolved for the policy's place. */
public data class ResolvedAdapter(
	val kind: AdapterKind,
	val version: String,
	val options: JsonObject? = null,
)

/** Consent grant granularity for a purpose. */
internal enum class GrantGranularity {
	PURPOSE,
	OPERATION,
}

/** Pre-computed lookup index attached lazily to a [ResolvedPolicy]. */
internal class PolicyIndex(
	val operations: Map<String, ResolvedOperation>,
	val constraints: Map<String, List<Constraint>>,
	val granularity: Map<Purpose, GrantGranularity>,
	val rightsById: Map<String, ResolvedRight>,
)

/**
 * A resolved policy handed to the client by the server.
 *
 * Decode from wire JSON with [ResolvedPolicy.decode]. Lookups used by [gate] and
 * [envelope] are indexed lazily once per policy instance so repeated checks do not
 * re-parse JSON or rescan lists.
 */
public data class ResolvedPolicy(
	val engine: String,
	val artifact: String,
	val coverage: CoverageStatus,
	val age: ResolvedAge,
	val operations: List<ResolvedOperation>,
	val constraints: List<Constraint>,
	val rights: List<ResolvedRight>,
	val signals: List<SignalBinding>,
	val settings: ResolvedSettings,
	val notices: List<NoticeVersion>,
	val templateSet: String?,
	val reaskAfter: String? = null,
	val agentOptOutRequiresSignedPermission: Boolean,
	val container: Container,
	val edgeStyle: EdgeStyle,
	val close: Boolean,
	val block: Boolean,
	val preselected: List<Purpose>,
	val appearance: JsonObject? = null,
	val terms: Map<String, Map<String, String>>? = null,
	val adapters: List<ResolvedAdapter>? = null,
	val hash: String,
) {
	internal val index: PolicyIndex by lazy(LazyThreadSafetyMode.PUBLICATION) {
		buildPolicyIndex(this)
	}

	/** Encodes this policy back into canonical JSON form. */
	internal fun toJsonElement(): JsonObject = encodeResolvedPolicy(this)

	public companion object {
		/** Decodes a [ResolvedPolicy] from a JSON string. */
		public fun decode(json: String): ResolvedPolicy = decodeResolvedPolicy(parseJsonObject(json, "ResolvedPolicy"))

		/** Decodes a [ResolvedPolicy] from a parsed [JsonObject]. */
		public fun decode(json: JsonObject): ResolvedPolicy = decodeResolvedPolicy(json)
	}
}

internal fun syntheticKey(purpose: Purpose): String = "purpose:${purpose.wire}"

internal fun isSyntheticKey(key: String): Boolean = key.startsWith("purpose:")

internal fun uniqueSorted(items: Iterable<String>): List<String> =
	items.distinct().sortedWith(::compareCodeUnits)

private fun computePurposeGranularity(
	vendors: VendorsMode?,
	operations: List<ResolvedOperation>,
	constraints: Map<String, List<Constraint>>,
	purpose: Purpose,
): GrantGranularity {
	val siteOps = operations.filter { !it.synthetic && !isSyntheticKey(it.key) && purpose in it.purposes }
	if (siteOps.isEmpty()) {
		return GrantGranularity.PURPOSE
	}
	if (vendors == VendorsMode.CHOICE) {
		return GrantGranularity.OPERATION
	}
	val signatures = HashSet<String>()
	for (op in siteOps) {
		val reqs = constraints[op.key].orEmpty()
			.filter { it.purpose == purpose }
			.map { it.requirement.wire }
			.distinct()
			.sortedWith(::compareCodeUnits)
			.joinToString(",")
		signatures.add(reqs)
	}
	return if (signatures.size > 1) GrantGranularity.OPERATION else GrantGranularity.PURPOSE
}

private fun buildPolicyIndex(policy: ResolvedPolicy): PolicyIndex {
	val operationsMap = LinkedHashMap<String, ResolvedOperation>(policy.operations.size * 2)
	for (op in policy.operations) {
		operationsMap[op.key] = op
	}
	val constraintsMap = LinkedHashMap<String, MutableList<Constraint>>()
	for (c in policy.constraints) {
		constraintsMap.getOrPut(c.operation) { ArrayList() }.add(c)
	}
	val granularity = LinkedHashMap<Purpose, GrantGranularity>()
	for (op in policy.operations) {
		for (q in op.purposes) {
			if (q !in granularity) {
				granularity[q] = computePurposeGranularity(policy.settings.vendors, policy.operations, constraintsMap, q)
			}
		}
	}
	val rightsMap = LinkedHashMap<String, ResolvedRight>(policy.rights.size * 2)
	for (r in policy.rights) {
		rightsMap[r.id] = r
	}
	return PolicyIndex(
		operations = operationsMap,
		constraints = constraintsMap,
		granularity = granularity,
		rightsById = rightsMap,
	)
}
