package com.inth.core.iab

import com.inth.core.model.ConsentCategory
import com.inth.core.policies.Actor
import com.inth.core.policies.Constraint
import com.inth.core.policies.Deliveries
import com.inth.core.policies.GateInput
import com.inth.core.policies.Control
import com.inth.core.policies.Envelope
import com.inth.core.policies.GateReason
import com.inth.core.policies.GrantGranularity
import com.inth.core.policies.NoticePlacement
import com.inth.core.policies.Purpose
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.SessionState
import com.inth.core.policies.constraintReasons
import com.inth.core.policies.grantGranularity
import com.inth.core.policies.isSyntheticKey
import com.inth.core.policies.siteOperationBlockReason
import com.inth.core.session.SessionGateReason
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

	/** The TCF purposes each Inth category maps to: `tcfPurposeCategories` in Swift. */
	private val purposesOf: Map<Purpose, List<Int>> = (1..11).groupBy { requireNotNull(categoryFor(it)) }

	/**
	 * The category grants [purposeConsents] alone make: a category is granted only when every
	 * TCF purpose mapped to it is consented. `tcfPurposesToCategories` in Swift and on the web.
	 */
	fun categoriesFor(purposeConsents: Collection<Int>): Map<Purpose, Boolean> =
		purposesOf.mapValues { (_, ids) -> purposeConsents.containsAll(ids) }

	/**
	 * The optional categories a TCF selection grants: each one whose TCF purposes are all
	 * consented. Legitimate interest grants none. `tcfPurposesToCategories` in Swift and in the
	 * web session.
	 */
	fun categories(purposeConsents: Collection<Int>): Map<ConsentCategory, Boolean> =
		IabPurposeCategories.purposes.mapValues { (_, ids) -> purposeConsents.containsAll(ids) }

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

	/** A press of the envelope's Accept all or Reject all control. */
	enum class Blanket { ACCEPT, REJECT }

	/**
	 * The gates as they will stand once the session records [blanket] or [draft], so a save
	 * leaves out of its TC String the purposes whose category stays closed:
	 * `predictPostSaveGates` in Swift and on the web. A gate a grant cannot open, such as an
	 * opt-out or a prohibition, stays closed. [state] at [at] tells which consents the save
	 * cannot give, a separate or guardian consent, still stand.
	 */
	fun predictPostSaveGates(
		gates: Map<String, SessionGateResult>,
		policy: ResolvedPolicy?,
		envelope: Envelope?,
		blanket: Blanket?,
		draft: Map<String, Boolean>,
		state: SessionState,
		at: String,
	): Map<String, SessionGateResult> {
		val predicted = LinkedHashMap(gates)
		val controls = envelope?.controls.orEmpty()
		// Separate consents the draft turns on, as `operation|activity`. Accept all grants none.
		val separateOn = if (blanket != null) {
			emptySet()
		} else {
			draft.mapNotNull { (id, value) ->
				(controls.firstOrNull { it.id == id } as? Control.SeparateSwitch)
					?.takeIf { value }
					?.let { "${it.operation}|${it.activity.wire}" }
			}.toSet()
		}
		val marked = LinkedHashSet<Purpose>()
		// What the save last asked of each gate: a gate it opens may stay closed on a hard block.
		val asked = HashMap<String, Boolean>()
		fun mark(key: String, open: Boolean) {
			asked[key] = open
			if (open && isHardBlocked(key, predicted[key], policy, separateOn, state, at)) return
			predicted[key] = SessionGateResult(open = open, reasons = emptyList(), nextChangeAt = null)
		}
		fun markPurpose(purpose: Purpose, open: Boolean) {
			marked += purpose
			mark("purpose:${purpose.wire}", open)
		}
		val accept = controls.filterIsInstance<Control.AcceptAll>().firstOrNull()
		val reject = controls.filterIsInstance<Control.RejectAll>().firstOrNull()
		when {
			blanket == Blanket.ACCEPT && accept != null -> {
				accept.grants.purposes.forEach { markPurpose(it, true) }
				accept.grants.operations.forEach { mark(it, true) }
			}
			blanket == Blanket.REJECT && reject != null -> {
				reject.refuses.purposes.forEach { markPurpose(it, false) }
				reject.refuses.operations.forEach { mark(it, false) }
			}
			else -> for ((id, value) in draft) {
				when (val control = controls.firstOrNull { it.id == id }) {
					is Control.PurposeSwitch -> for (purpose in control.purposes) {
						markPurpose(purpose, value)
						if (policy != null && grantGranularity(policy, purpose) == GrantGranularity.OPERATION) {
							policy.operations.filter { !it.synthetic && purpose in it.purposes }.forEach { mark(it.key, value) }
						}
					}
					is Control.OperationSwitch -> {
						marked += control.purposes
						mark(control.operation, value)
					}
					else -> mark(id, value)
				}
			}
		}
		// Under operation granularity a purpose stands only while every site operation that can
		// take its consent holds that consent: an operation the save leaves closed for this purpose
		// closes the purpose, one closed only by another purpose's consent does not. As the
		// engine's `consentReason`, operations without a consent for the purpose, and those a
		// prohibition, exercised right or active signal blocks, are left out; with none left the
		// purpose stays closed.
		if (policy != null) {
			val input = GateInput(policy = policy, state = state, delivered = Deliveries(), at = at)
			for (purpose in marked) {
				if (grantGranularity(policy, purpose) != GrantGranularity.OPERATION) continue
				val consentOps = policy.operations.filter { op ->
					!op.synthetic && !isSyntheticKey(op.key) &&
						policy.index.constraints[op.key].orEmpty().any { it.purpose == purpose && it.requirement == Requirement.CONSENT }
				}
				if (consentOps.isEmpty()) continue
				val siteOps = consentOps.filter { siteOperationBlockReason(input, it.key) == null }
				val key = "purpose:${purpose.wire}"
				fun holds(op: String): Boolean {
					val gate = predicted[op] ?: return false
					if (gate.open) return true
					if (asked[op] == false) return false
					// What still closes the operation: all of its reasons, or after a grant from this
					// save, only those the grant cannot overcome.
					val left = if (asked[op] == true) {
						gate.reasons.filter { isHardReason(op, it, policy, separateOn, state, at) }
					} else {
						gate.reasons
					}
					return left.isNotEmpty() && left.none { closesPurpose(it, purpose) }
				}
				if (predicted[key]?.open == true && (siteOps.isEmpty() || !siteOps.all { holds(it.key) })) {
					predicted[key] = SessionGateResult(open = false, reasons = emptyList(), nextChangeAt = null)
				}
			}
		}
		return predicted
	}

	/**
	 * Reasons a grant from this save cannot overcome. A separate consent ([GateReason.NoGrant]
	 * with an activity) stands only when the save turns on its switch: Accept all never does.
	 * An expired or invalidated grant carries no activity, so the operation's consents this save
	 * cannot give are checked one by one: one that no longer stands keeps the gate closed.
	 * A notice placed behind a persistent link is not delivered by the save's press.
	 */
	private fun isHardBlocked(
		key: String,
		gate: SessionGateResult?,
		policy: ResolvedPolicy?,
		separateOn: Set<String>,
		state: SessionState,
		at: String,
	): Boolean = gate?.reasons.orEmpty().any { isHardReason(key, it, policy, separateOn, state, at) }

	private fun isHardReason(
		key: String,
		reason: SessionGateReason,
		policy: ResolvedPolicy?,
		separateOn: Set<String>,
		state: SessionState,
		at: String,
	): Boolean =
		when (reason) {
			// A device-local refusal stays until the person switches the vendor back on.
			SessionGateReason.PolicyPending, SessionGateReason.RefusedOnDevice -> true
			is SessionGateReason.Engine -> when (val r = reason.reason) {
				is GateReason.Prohibited, is GateReason.RightExercised, is GateReason.SignalActive,
				is GateReason.Objected, is GateReason.UnsupportedSemantics,
				-> true
				is GateReason.NoGrant ->
					r.grantBy == Actor.GUARDIAN || (r.activity != null && "$key|${r.activity.wire}" !in separateOn)
				is GateReason.NoticeUndelivered ->
					policy?.notices.orEmpty().any { it.id == r.notice && it.placement == NoticePlacement.PERSISTENT_LINK }
				is GateReason.GrantExpired -> lapsedBeyondSave(key, r.purpose, policy, separateOn, state, at)
				is GateReason.GrantInvalidated -> lapsedBeyondSave(key, r.purpose, policy, separateOn, state, at)
				else -> false
			}
		}

	/**
	 * Whether [reason] on a site operation keeps the engine's [purpose] gate closed. The engine's
	 * `consentReason` reads only the operation's consents for that purpose, its unsupported
	 * semantics and a migrated denial: another purpose's consent, a notice or an objection does
	 * not close it. A reason the device or the pending policy adds closes every purpose.
	 */
	private fun closesPurpose(reason: SessionGateReason, purpose: Purpose): Boolean = when (reason) {
		SessionGateReason.PolicyPending, SessionGateReason.RefusedOnDevice -> true
		is SessionGateReason.Engine -> when (val r = reason.reason) {
			is GateReason.NoGrant -> r.purpose == purpose
			is GateReason.GrantExpired -> r.purpose == purpose
			is GateReason.GrantInvalidated -> r.purpose == purpose
			is GateReason.MigratedDenial, is GateReason.UnsupportedSemantics, is GateReason.UnknownOperation -> true
			else -> false
		}
	}

	/**
	 * Whether a consent on [key] for [purpose] that this save cannot give no longer stands: a
	 * separate consent whose switch the save leaves alone, or one only a guardian gives.
	 */
	private fun lapsedBeyondSave(
		key: String,
		purpose: Purpose,
		policy: ResolvedPolicy?,
		separateOn: Set<String>,
		state: SessionState,
		at: String,
	): Boolean {
		policy ?: return false
		val op = policy.operations.firstOrNull { it.key == key } ?: return false
		val input = GateInput(policy = policy, state = state, delivered = Deliveries(), at = at)
		return policy.constraints.any { c: Constraint ->
			c.operation == key &&
				c.purpose == purpose &&
				c.requirement == Requirement.CONSENT &&
				(c.grantBy == Actor.GUARDIAN || (c.separate && "$key|${c.activity.wire}" !in separateOn)) &&
				constraintReasons(input, op, c).reasons.isNotEmpty()
		}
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
