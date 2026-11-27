package com.inth.core.gpp

import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentModel
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.PolicyResolution
import com.inth.core.policies.AdapterKind
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.SessionState
import com.inth.core.policy.isOptedOut

/**
 * MSPA mode for covered transactions: `GPPMspaMode` in `@c15t/iab/gpp`.
 */
enum class GppMspaMode(val wireName: String) {
	OPT_OUT_OPTION("opt-out-option"),
	SERVICE_PROVIDER("service-provider"),
	;

	companion object {
		fun fromWireName(value: String?): GppMspaMode? = entries.firstOrNull { it.wireName == value }
	}
}

/** Turns GPP on, with the options web Inth's `gpp` option takes that apply on a device. */
data class GppOptions(
	val mspaMode: GppMspaMode? = null,
	val optOutCategories: List<ConsentCategory>? = null,
	val tcf: Boolean = true,
)

/** The GPP sections that apply to a snapshot, and the string that carries them. */
data class GppSignal(val sections: List<GppSection>) {
	val gppString: String = requireNotNull(GppEncoder.encodeGppString(sections)) { "GPP: no section." }
	val sectionIds: List<Int> = sections.map { it.id }.sorted()
}

/**
 * Resolves applicable GPP sections (TCF EU and US National) from a [ConsentSnapshot]
 * and its policy session's [ResolvedPolicy] and [SessionState].
 */
object GppResolver {
	private val GENERAL_NOTICES = setOf("SharingNotice")
	private val OPT_OUT_NOTICES = setOf("SaleOptOutNotice", "SharingOptOutNotice", "TargetedAdvertisingOptOutNotice")
	private val OPT_OUTS = setOf("SaleOptOut", "SharingOptOut", "TargetedAdvertisingOptOut")

	fun resolve(
		snapshot: ConsentSnapshot,
		policy: ResolvedPolicy?,
		tcString: String?,
		options: GppOptions?,
		sessionState: SessionState? = null,
	): GppSignal? {
		if (options == null || policy == null || !snapshot.ready || snapshot.policyPending ||
			snapshot.resolution.status != PolicyResolution.STATUS_MATCHED
		) {
			return null
		}
		val sections = mutableListOf<GppSection>()
		val hasIabAdapter = policy.adapters?.any { it.kind == AdapterKind.IAB_TCF } == true
		if (snapshot.model == ConsentModel.IAB || hasIabAdapter) {
			if (options.tcf && !tcString.isNullOrEmpty()) {
				sections += GppSection(GPP_TCF_EU_SECTION_ID, tcString)
			}
		}
		val hasGppAdapter = policy.adapters?.any { it.kind == AdapterKind.IAB_GPP } == true
		val territory = policy.coverage.territory?.uppercase()
		val isUs = country(snapshot) == "US" || territory == "US" || territory?.startsWith("US-") == true
		if ((isUs && policy.rights.isNotEmpty()) || hasGppAdapter) {
			sections += GppSection(
				GppUsNational.ID,
				GppEncoder.encodeUsNational(
					usNationalValues(snapshot, policy, options, sessionState),
					snapshot.privacySignals.gpc.active,
				),
			)
		}
		return if (sections.isEmpty()) null else GppSignal(sections)
	}

	internal fun country(snapshot: ConsentSnapshot): String? =
		(snapshot.overrides.country ?: snapshot.location?.country)?.uppercase()

	fun usNationalValues(
		snapshot: ConsentSnapshot,
		policy: ResolvedPolicy,
		options: GppOptions,
		sessionState: SessionState? = null,
	): Map<String, List<Int>> {
		val disclosed = policy.duties.noticeAtCollection == true || policy.notices.isNotEmpty()
		val optedOut = isOptedOut(snapshot, policy, options.optOutCategories, sessionState)
		val covered = options.mspaMode != null
		val serviceProvider = options.mspaMode == GppMspaMode.SERVICE_PROVIDER
		fun yesNo(value: Boolean) = if (value) 1 else 2
		val values = LinkedHashMap<String, List<Int>>()
		for (field in GppUsNational.CORE) {
			val count = field.count
			values[field.name] = when {
				count != null -> List(count) { 0 }
				field.name == "Version" -> listOf(GppUsNational.VERSION)
				field.name in GENERAL_NOTICES -> listOf(yesNo(disclosed))
				field.name in OPT_OUT_NOTICES -> listOf(if (serviceProvider) 0 else 1)
				field.name in OPT_OUTS -> listOf(if (serviceProvider) 0 else yesNo(optedOut))
				field.name == "MspaCoveredTransaction" -> listOf(yesNo(covered))
				field.name == "MspaOptOutOptionMode" ->
					listOf(if (covered) yesNo(options.mspaMode == GppMspaMode.OPT_OUT_OPTION) else 0)
				field.name == "MspaServiceProviderMode" -> listOf(if (covered) yesNo(serviceProvider) else 0)
				else -> listOf(0)
			}
		}
		return values
	}
}
