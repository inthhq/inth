package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Per-destination consent state [RudderStackIntegration] passes to RudderStack's
 * consent filter (`RudderConsentFilter` / `consentManagement`).
 *
 * @property categories Whether each mapped RudderStack consent ID is allowed (`true`) or denied (`false`).
 * @property allowedConsentIds Sorted consent IDs currently allowed.
 * @property deniedConsentIds Sorted consent IDs currently denied.
 */
data class RudderStackConsent(
	val categories: Map<String, Boolean>,
	val allowedConsentIds: List<String>,
	val deniedConsentIds: List<String>,
) {
	companion object {
		fun from(categories: Map<String, Boolean>): RudderStackConsent {
			val sortedKeys = categories.keys.sorted()
			val allowed = ArrayList<String>()
			val denied = ArrayList<String>()
			for (key in sortedKeys) {
				if (categories[key] == true) allowed += key else denied += key
			}
			return RudderStackConsent(
				categories = LinkedHashMap(categories),
				allowedConsentIds = allowed,
				deniedConsentIds = denied,
			)
		}
	}
}

/**
 * Keep RudderStack mobile opt-out (`putOptOut` / `optOut`) and optional destination
 * consent mapping in sync with Inth consent.
 *
 * Without [categoryMapping], gates [putOptOut] on a single [category] (defaulting to
 * analytics): pending, denied and closed states opt out (`true`), and a grant opts in
 * (`false`). With [categoryMapping], maps each Inth category to one or more
 * RudderStack destination consent IDs and opts out (`putOptOut(true)`) whenever no
 * mapped ID is allowed. When [setConsent] is provided, updates the destination consent
 * map before opting in on grant, and opts out before sending all-denied IDs on full
 * withdrawal (running both even if the first throws). The helper adds no RudderStack
 * dependency.
 *
 * Callbacks run synchronously on the publishing thread, serialized per helper.
 * Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param category Optional category controlling opt-out when [categoryMapping] is `null`. Defaults to analytics.
 * @param categoryMapping Optional map from optional Inth categories to RudderStack consent IDs.
 * @param putOptOut Call RudderStack's opt-out API (`true` stops collection, `false` resumes).
 * @param setConsent Optional callback applying destination consent IDs to RudderStack's consent filter.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If [category] is necessary or [categoryMapping] is invalid.
 */
class RudderStackIntegration(
	core: ConsentCore,
	category: ConsentCategory = ConsentCategory.ANALYTICS,
	categoryMapping: Map<ConsentCategory, List<String>>? = null,
	putOptOut: (Boolean) -> Unit,
	setConsent: ((RudderStackConsent) -> Unit)? = null,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private data class State(val optOut: Boolean, val consent: RudderStackConsent)

	private val binding: ConsentBinding<State>

	init {
		val effectiveMapping = categoryMapping ?: run {
			require(category.optional) { "Analytics integrations require an optional consent category." }
			mapOf(category to listOf(category.wireName))
		}
		val (categories, requirements) = normalizeCategoryMapping(effectiveMapping)
		binding = ConsentBinding(
			core = core,
			category = categories.first(),
			onError = onError,
			read = { isAllowed ->
				val map = LinkedHashMap<String, Boolean>(requirements.size)
				for ((id, required) in requirements) {
					map[id] = required.all(isAllowed)
				}
				val consent = RudderStackConsent.from(map)
				State(optOut = consent.allowedConsentIds.isEmpty(), consent = consent)
			},
			categories = categories,
		) { previous, state, current ->
			if (!state.optOut) {
				setConsent?.invoke(current().consent)
				val now = current()
				if (!now.optOut) {
					if (previous?.optOut != false) putOptOut(false)
				} else {
					runAll(
						{ putOptOut(true) },
						{ setConsent?.invoke(now.consent) },
					)
				}
			} else {
				runAll(
					{ putOptOut(true) },
					{ setConsent?.invoke(state.consent) },
				)
			}
		}
	}

	/** Reapply current consent after RudderStack is reinitialized or reset. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing, opt out and mark every mapped consent ID denied. Safe to call more than once. */
	override fun close() = binding.close()
}
