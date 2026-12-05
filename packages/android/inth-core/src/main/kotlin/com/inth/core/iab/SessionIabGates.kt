package com.inth.core.iab

import com.inth.core.policies.GrantGranularity
import com.inth.core.policies.Purpose
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.grantGranularity
import com.inth.core.session.SessionGateResult

/**
 * How a policy session's gates bound a TCF decision: `SessionIAB.isCategoryGateOpen` in
 * Swift. A consent the TC String records counts only while the Inth category its TCF
 * purpose maps to is open, so a withdrawal, an expired grant or an opt-out signal closes
 * the vendor gate without a new TC String.
 */
internal object SessionIabGates {
	/** The Inth category each TCF purpose maps to: `categoryForTcfPurpose` in Swift. */
	fun categoryFor(purposeId: Int): Purpose? = when (purposeId) {
		1 -> Purpose.NECESSARY
		2, 3, 4 -> Purpose.MARKETING
		5, 6 -> Purpose.EXPERIENCE
		7, 8, 9 -> Purpose.MEASUREMENT
		10, 11 -> Purpose.FUNCTIONALITY
		else -> null
	}

	/**
	 * Whether the category gate for TCF [purposeId] is open. Necessary stays open unless the
	 * policy closes it. Under operation granularity, every site operation of the category
	 * being open also counts.
	 */
	fun isCategoryOpen(gates: Map<String, SessionGateResult>, purposeId: Int, policy: ResolvedPolicy?): Boolean {
		val category = categoryFor(purposeId) ?: return false
		val direct = gates["purpose:${category.wire}"]
		if (direct != null) {
			if (direct.open) return true
		} else if (category == Purpose.NECESSARY) {
			return true
		}
		if (policy != null && grantGranularity(policy, category) == GrantGranularity.OPERATION) {
			val siteOps = policy.operations.filter { !it.synthetic && category in it.purposes }
			if (siteOps.isNotEmpty() && siteOps.all { gates[it.key]?.open == true }) return true
		}
		return false
	}

	/**
	 * [choices] without the purpose consents whose category gate is closed, and without ad
	 * tech provider grants once purposes 1, 3 and 4 are not all left: `narrowChoices` in Swift.
	 * The flag tells whether anything was taken away.
	 */
	fun narrowChoices(
		choices: IabChoices,
		gates: Map<String, SessionGateResult>,
		policy: ResolvedPolicy?,
	): Pair<IabChoices, Boolean> {
		val kept = choices.purposeConsents.filter { isCategoryOpen(gates, it, policy) }
		if (kept.size == choices.purposeConsents.size) return choices to false
		val providers = choices.adTechProviderConsents?.let {
			if (kept.containsAll(adTechProviderPurposeIds)) it else emptyList()
		}
		return choices.copy(purposeConsents = kept, adTechProviderConsents = providers) to true
	}
}
