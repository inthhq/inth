package com.inth.core.gpp

import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.PolicyResolution
import com.inth.core.policies.Activity
import com.inth.core.policies.AdapterKind
import com.inth.core.policies.Purpose
import com.inth.core.policies.ResolvedAdapter
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.SignalKind
import com.inth.core.session.ConsentSession
import com.inth.core.session.SessionGateResult
import com.inth.core.session.SessionStatus
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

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

/** How US visitors are signalled: `GPPUSApproach` on web. */
enum class GppUsApproach(val wireName: String) {
	/** The visitor's state section (`usca`, `usva`, …); [GppUsFallback] decides when there is none. */
	STATE("state"),

	/** The MSPA US National section (`usnat`) for every US visitor. */
	NATIONAL("national"),
	;

	companion object {
		fun fromWireName(value: String?): GppUsApproach? = entries.firstOrNull { it.wireName == value }
	}
}

/** Under [GppUsApproach.STATE], what a US visitor gets with no state section: `GPPUSFallback` on web. */
enum class GppUsFallback(val wireName: String) {
	/** The MSPA US National section. */
	USNAT("usnat"),

	/** No section. */
	NONE("none"),
	;

	companion object {
		fun fromWireName(value: String?): GppUsFallback? = entries.firstOrNull { it.wireName == value }
	}
}

/** Turns GPP on, with the options web Inth's `gpp` option takes that apply on a device. */
data class GppOptions(
	val mspaMode: GppMspaMode? = null,
	/**
	 * Not read under a policy session, as on web and Swift: the policy's rights and
	 * gates decide the opt-outs. Kept so existing configuration still compiles.
	 */
	val optOutCategories: List<ConsentCategory>? = null,
	/** Add the TCF EU section under an `iab-tcf` policy. With `false` that policy gets no section. */
	val tcf: Boolean = true,
	val usApproach: GppUsApproach = GppUsApproach.STATE,
	val usFallback: GppUsFallback = GppUsFallback.USNAT,
)

/** The GPP sections that apply to a snapshot, and the string that carries them. */
data class GppSignal(val sections: List<GppSection>) {
	val gppString: String = requireNotNull(GppEncoder.encodeGppString(sections)) { "GPP: no section." }
	val sectionIds: List<Int> = sections.map { it.id }.sorted()
}

/**
 * Resolves the GPP section for a policy session: a port of
 * `packages/sdk/iab/src/session/create-session-gpp.ts`, so a device and a web page
 * given the same session write the same string. `SessionGPP.swift` does the same on Apple.
 *
 * GPP needs the host's [GppOptions] and an `iab-gpp` adapter on the resolved policy.
 * An `iab-tcf` policy gets the TCF EU section (or none with `tcf = false`); any other
 * policy gets the visitor's US state section, or US National per [GppUsApproach] and
 * [GppUsFallback].
 */
internal object GppResolver {
	private val OPT_OUT_FALLBACK_PURPOSES = listOf(Purpose.ANALYTICS, Purpose.MARKETING)

	/** Gate reasons that mean the visitor has not permitted a purpose: `NOT_PERMITTED_REASONS` on web. */
	private val NOT_PERMITTED_REASONS = setOf(
		"no-grant",
		"grant-expired",
		"grant-invalidated",
		"objected",
		"migrated-denial",
		"right-exercised",
		"signal-active",
	)

	fun resolve(
		snapshot: ConsentSnapshot,
		session: ConsentSession,
		tcString: String?,
		options: GppOptions?,
	): GppSignal? {
		if (options == null || !snapshot.ready || snapshot.policyPending ||
			snapshot.resolution.status != PolicyResolution.STATUS_MATCHED
		) {
			return null
		}
		val view = session.view ?: return null
		if (session.status == SessionStatus.FAILED) return null
		if (!hasGppAdapter(view.adapters)) return null
		if (hasTcfAdapter(view.adapters)) {
			if (!options.tcf || tcString.isNullOrEmpty()) return null
			return GppSignal(listOf(GppSection(GPP_TCF_EU_SECTION_ID, tcString)))
		}
		val section = usSection(
			view.resolution.place.territory,
			snapshot.overrides.country,
			snapshot.overrides.region,
			options.usApproach,
			options.usFallback,
		) ?: return null
		val gpc = snapshot.privacySignals.gpc.active ||
			session.state.signals.any { it.signal == SignalKind.GPC && it.optedBackInAt == null }
		val values = usSectionValues(section, view.policy, session, options.mspaMode)
		return GppSignal(listOf(GppSection(section.id, GppEncoder.encodeUsSection(section, values, gpc))))
	}

	internal fun hasGppAdapter(adapters: List<ResolvedAdapter>): Boolean =
		adapters.any { it.kind == AdapterKind.IAB_GPP }

	/** `findTcfAdapter` on web: an `iab-tcf` adapter that names a numeric CMP ID. */
	internal fun hasTcfAdapter(adapters: List<ResolvedAdapter>): Boolean =
		adapters.any { adapter ->
			adapter.kind == AdapterKind.IAB_TCF &&
				(adapter.options?.get("cmpId") as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull != null
		}

	/**
	 * The US section for a territory such as `US-CA`, or `null` outside the US.
	 * A country override wins; the territory's region applies only when the override
	 * names no other country. `resolveSessionUSSection` on web.
	 */
	fun usSection(
		territory: String?,
		overrideCountry: String?,
		overrideRegion: String?,
		approach: GppUsApproach,
		fallback: GppUsFallback,
	): GppUsSection? {
		val upper = territory?.takeIf { it.isNotEmpty() }?.uppercase()
		val dash = upper?.indexOf('-') ?: -1
		val territoryCountry = if (dash == -1) upper else upper!!.substring(0, dash)
		val territoryRegion = if (dash == -1) null else upper!!.substring(dash + 1)
		val forcedCountry = overrideCountry?.uppercase()
		val country = forcedCountry ?: territoryCountry
		val fallbackRegion = if (forcedCountry == null || forcedCountry == territoryCountry) territoryRegion else null
		var region = (overrideRegion ?: fallbackRegion)?.uppercase()
		if (region != null && country != null && region.startsWith("$country-")) {
			region = region.substring(country.length + 1)
		}
		if (country != "US") return null
		if (approach == GppUsApproach.NATIONAL) return GppUsSection.NATIONAL
		region?.let { GppUsSection.STATES[it] }?.let { return it }
		return if (fallback == GppUsFallback.USNAT) GppUsSection.NATIONAL else null
	}

	/** Core field values for [section]: `resolveSessionUSSectionValues` on web. */
	internal fun usSectionValues(
		section: GppUsSection,
		policy: ResolvedPolicy,
		session: ConsentSession,
		mspaMode: GppMspaMode?,
	): Map<String, List<Int>> {
		fun yesNo(value: Boolean) = if (value) 1 else 2
		fun hasRight(activity: Activity) = policy.rights.any { activity in it.activities }
		val hasNotice = policy.settings.noticeAtCollection == true || policy.notices.isNotEmpty()
		val covered = mspaMode != null
		val serviceProvider = mspaMode == GppMspaMode.SERVICE_PROVIDER
		val sensitiveNotice = if (hasRight(Activity.SENSITIVE_USE)) 1 else 0
		val gates = session.gates
		fun optedOut(activity: Activity) = isOptedOutOf(session, policy, gates, activity)

		val scalars: Map<String, () -> Int> = mapOf(
			"MspaCoveredTransaction" to { yesNo(covered) },
			"MspaOptOutOptionMode" to { if (covered) yesNo(mspaMode == GppMspaMode.OPT_OUT_OPTION) else 0 },
			"MspaServiceProviderMode" to { if (covered) yesNo(serviceProvider) else 0 },
			"ProcessingNotice" to { yesNo(hasNotice) },
			"SaleOptOut" to { if (serviceProvider) 0 else yesNo(optedOut(Activity.SALE)) },
			"SaleOptOutNotice" to { if (serviceProvider) 0 else yesNo(hasRight(Activity.SALE)) },
			"SensitiveDataLimitUseNotice" to { sensitiveNotice },
			"SensitiveDataLimitUseOptOut" to {
				if (hasRight(Activity.SENSITIVE_USE)) yesNo(!session.allows(Activity.SENSITIVE_USE)) else 0
			},
			"SensitiveDataOptOutNotice" to { sensitiveNotice },
			"SensitiveDataProcessingOptOutNotice" to { sensitiveNotice },
			"SharingNotice" to { yesNo(hasNotice) },
			"SharingOptOut" to { if (serviceProvider) 0 else yesNo(optedOut(Activity.SHARE)) },
			"SharingOptOutNotice" to { if (serviceProvider) 0 else yesNo(hasRight(Activity.SHARE)) },
			"TargetedAdvertisingOptOut" to { if (serviceProvider) 0 else yesNo(optedOut(Activity.TARGETED_ADS)) },
			"TargetedAdvertisingOptOutNotice" to { if (serviceProvider) 0 else yesNo(hasRight(Activity.TARGETED_ADS)) },
			"Version" to { section.version },
		)
		val values = LinkedHashMap<String, List<Int>>()
		for (field in section.core) {
			val count = field.count
			values[field.name] = if (count != null) List(count) { 0 } else listOf(scalars[field.name]?.invoke() ?: 0)
		}
		return values
	}

	/**
	 * The visitor used the right over [activity], a GPC signal the policy honours is on,
	 * or they have not permitted a purpose the policy ties to it. `isOptedOutOf` on web.
	 */
	private fun isOptedOutOf(
		session: ConsentSession,
		policy: ResolvedPolicy,
		gates: Map<String, SessionGateResult>,
		activity: Activity,
	): Boolean = !session.allows(activity) ||
		purposesTiedTo(policy, activity).any { !hasPermitted(policy, gates, it) }

	/** The purposes the policy ties to [activity], else the fallback purposes it has. */
	private fun purposesTiedTo(policy: ResolvedPolicy, activity: Activity): List<Purpose> {
		val tied = LinkedHashSet<Purpose>()
		for (operation in policy.operations) {
			val purpose = operation.purposes.firstOrNull() ?: continue
			if (operation.activitiesByPack.values.any { activity in it }) tied += purpose
		}
		for (right in policy.rights) {
			for (target in right.targets) {
				if (target.activity == activity) tied += target.purpose
			}
		}
		if (tied.isNotEmpty()) return tied.toList()
		return OPT_OUT_FALLBACK_PURPOSES.filter { purpose ->
			policy.operations.any { it.purposes.firstOrNull() == purpose }
		}
	}

	private fun withheld(gate: SessionGateResult?): Boolean =
		gate != null && !gate.open && gate.reasons.any { it.kind in NOT_PERMITTED_REASONS }

	/** The purpose's own gate is not withheld, or no operation serving it is. */
	private fun hasPermitted(
		policy: ResolvedPolicy,
		gates: Map<String, SessionGateResult>,
		purpose: Purpose,
	): Boolean {
		val own = gates["purpose:${purpose.wire}"]
		if (own != null) return !withheld(own)
		return policy.operations
			.filter { it.purposes.firstOrNull() == purpose }
			.none { withheld(gates[it.key]) }
	}
}
