package com.inth.core.session

import com.inth.core.policies.Action
import com.inth.core.policies.Activity
import com.inth.core.policies.Control
import com.inth.core.policies.Envelope
import com.inth.core.policies.GrantGranularity
import com.inth.core.policies.Purpose
import com.inth.core.policies.Refusal
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.Scope
import com.inth.core.policies.SessionState
import com.inth.core.policies.SignalTargetBinding
import com.inth.core.policies.SwitchValue
import com.inth.core.policies.canResolicit
import com.inth.core.policies.compareCodeUnits
import com.inth.core.policies.grantGranularity
import com.inth.core.policies.migratedDenial
import com.inth.core.policies.restrictionCovers
import com.inth.core.policies.syntheticKey

/** An act draft before [ConsentSession] stamps ids, revisions, and captures. */
public data class ActDraft(
	val action: Action,
	val target: String,
	val control: String,
	val decisions: List<V3Decision>? = null,
	val right: String? = null,
	val step: Int? = null,
	val bindings: List<SignalTargetBinding>? = null,
)

private const val PURPOSE_PREFIX = "purpose:"

private fun sourcesOf(
	policy: ResolvedPolicy,
	operation: String,
	purpose: Purpose,
	activity: Activity?,
): List<String> {
	val sources = LinkedHashSet<String>()
	for (c in policy.constraints) {
		if (c.operation == operation &&
			c.purpose == purpose &&
			c.requirement == Requirement.CONSENT &&
			(if (activity == null) !c.separate else c.separate && c.activity == activity)
		) {
			sources.addAll(c.sources)
		}
	}
	return sources.sortedWith(::compareCodeUnits)
}

private fun makeDecision(
	policy: ResolvedPolicy,
	operation: String,
	purpose: Purpose,
	value: Boolean,
	activity: Activity? = null,
): V3Decision =
	V3Decision(
		operation = operation,
		purpose = purpose,
		value = value,
		constraintSources = sourcesOf(policy, operation, purpose, activity),
		activity = activity,
	)

private fun consentPurposes(policy: ResolvedPolicy, key: String): List<Purpose> {
	val purposes = LinkedHashSet<Purpose>()
	for (c in policy.constraints) {
		if (c.operation == key && c.requirement == Requirement.CONSENT && !c.separate) {
			purposes.add(c.purpose)
		}
	}
	return purposes.sortedWith { a, b -> compareCodeUnits(a.wire, b.wire) }
}

private fun decisionKeyOf(d: V3Decision): String =
	"${d.operation}|${d.purpose.wire}|${d.activity?.wire.orEmpty()}"

private fun uniqueDecisions(decisions: List<V3Decision>): List<V3Decision> {
	val seen = LinkedHashMap<String, V3Decision>()
	for (d in decisions) {
		seen[decisionKeyOf(d)] = d
	}
	return seen.values.sortedWith { a, b -> compareCodeUnits(decisionKeyOf(a), decisionKeyOf(b)) }
}

private fun switchFor(env: Envelope, d: V3Decision): Control? =
	env.controls.firstOrNull { c ->
		when {
			d.activity != null ->
				c is Control.SeparateSwitch &&
					c.operation == d.operation &&
					c.activity == d.activity &&
					c.purposes.firstOrNull() == d.purpose
			d.operation.startsWith(PURPOSE_PREFIX) ->
				c is Control.PurposeSwitch && c.id == d.operation
			else ->
				c is Control.OperationSwitch &&
					c.operation == d.operation &&
					d.purpose in c.purposes
		}
	}

private fun controlSwitchValue(control: Control?): SwitchValue? =
	when (control) {
		is Control.PurposeSwitch -> control.value
		is Control.OperationSwitch -> control.value
		is Control.SeparateSwitch -> control.value
		is Control.ConsentStep -> control.value
		else -> null
	}

private fun currentValue(
	state: SessionState,
	env: Envelope,
	d: V3Decision,
): SwitchValue {
	controlSwitchValue(switchFor(env, d))?.let { return it }
	val scope = env.controls.firstOrNull()?.scope ?: Scope.DEVICE
	var bestSeq = Int.MIN_VALUE
	var bestGranted = false
	for (g in state.grants) {
		if (g.scope == scope &&
			g.target == d.operation &&
			g.activity == d.activity &&
			(d.activity == null || g.purpose == d.purpose) &&
			g.seq > bestSeq
		) {
			bestSeq = g.seq
			bestGranted = true
		}
	}
	for (r in state.refusals) {
		if (r.scope == scope &&
			r.target == d.operation &&
			r.activity == d.activity &&
			(d.activity == null || r.purpose == d.purpose) &&
			r.seq > bestSeq
		) {
			bestSeq = r.seq
			bestGranted = false
		}
	}
	return when {
		bestSeq == Int.MIN_VALUE -> SwitchValue.Unanswered
		bestGranted -> SwitchValue.On
		else -> SwitchValue.Off
	}
}

private fun restrictiveActs(
	state: SessionState,
	env: Envelope,
	decisions: List<V3Decision>,
	control: String,
): List<ActDraft> {
	val off = uniqueDecisions(decisions.map { it.copy(value = false) })
	val granted = off.filter { currentValue(state, env, it) == SwitchValue.On }
	val unanswered = off.filter { currentValue(state, env, it) != SwitchValue.On }
	val acts = ArrayList<ActDraft>(2)
	if (unanswered.isNotEmpty()) {
		acts.add(
			ActDraft(
				action = Action.REFUSE,
				control = control,
				decisions = unanswered,
				target = decisionsTarget(unanswered),
			),
		)
	}
	if (granted.isNotEmpty()) {
		acts.add(
			ActDraft(
				action = Action.WITHDRAW,
				control = control,
				decisions = granted,
				target = decisionsTarget(granted),
			),
		)
	}
	return acts
}

private fun grantAct(decisions: List<V3Decision>, control: String): List<ActDraft> {
	if (decisions.isEmpty()) return emptyList()
	val on = uniqueDecisions(decisions.map { it.copy(value = true) })
	return listOf(
		ActDraft(
			action = Action.GRANT,
			control = control,
			decisions = on,
			target = decisionsTarget(on),
		),
	)
}

private fun separateUnder(
	policy: ResolvedPolicy,
	env: Envelope,
	parent: String,
): List<V3Decision> =
	env.controls.mapNotNull { c ->
		if (c is Control.SeparateSwitch && c.parent == parent) {
			makeDecision(
				policy = policy,
				operation = c.operation,
				purpose = c.purposes.firstOrNull() ?: Purpose.FUNCTIONALITY,
				value = false,
				activity = c.activity,
			)
		} else {
			null
		}
	}

/** `accept-all`: grants what the control lists; never guardian-only or separate constraints. */
internal fun acceptAllActs(policy: ResolvedPolicy, control: Control.AcceptAll): List<ActDraft> {
	val decisions = ArrayList<V3Decision>()
	for (q in control.grants.purposes) {
		decisions.add(makeDecision(policy, syntheticKey(q), q, true))
	}
	for (key in control.grants.operations) {
		for (q in consentPurposes(policy, key)) {
			decisions.add(makeDecision(policy, key, q, true))
		}
	}
	return grantAct(decisions, control.id)
}

/** `reject-all`: refuses what the control lists, separate constraints included. */
internal fun rejectAllActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control.RejectAll,
): List<ActDraft> {
	val decisions = ArrayList<V3Decision>()
	for (q in control.refuses.purposes) {
		decisions.add(makeDecision(policy, syntheticKey(q), q, false))
		decisions.addAll(separateUnder(policy, env, "purpose:${q.wire}"))
	}
	for (key in control.refuses.operations) {
		for (q in consentPurposes(policy, key)) {
			decisions.add(makeDecision(policy, key, q, false))
		}
		decisions.addAll(separateUnder(policy, env, "op:$key"))
	}
	for (c in env.controls) {
		if (c is Control.SeparateSwitch &&
			(c.operation in control.refuses.operations || c.purposes.any { it in control.refuses.purposes })
		) {
			decisions.add(
				makeDecision(
					policy = policy,
					operation = c.operation,
					purpose = c.purposes.firstOrNull() ?: Purpose.FUNCTIONALITY,
					value = false,
					activity = c.activity,
				),
			)
		}
	}
	return restrictiveActs(state, env, decisions, control.id)
}

private fun purposeGrants(
	policy: ResolvedPolicy,
	state: SessionState,
	q: Purpose,
	op: Control.OperationSwitch,
): Boolean {
	if (op.disabled || grantGranularity(policy, q) != GrantGranularity.OPERATION) {
		return false
	}
	val resolved = policy.operations.firstOrNull { it.key == op.operation } ?: return true
	return !migratedDenial(
		state,
		resolved,
		policy.constraints.filter { it.operation == op.operation },
	)
}

private fun switchDecisions(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control,
	value: Boolean,
): List<V3Decision> =
	when (control) {
		is Control.PurposeSwitch -> {
			val q = control.purposes.firstOrNull() ?: return emptyList()
			val out = ArrayList<V3Decision>()
			out.add(makeDecision(policy, syntheticKey(q), q, value))
			val nested = env.controls.filterIsInstance<Control.OperationSwitch>().filter { it.parent == control.id }
			for (op in nested) {
				if (!value || purposeGrants(policy, state, q, op)) {
					out.add(makeDecision(policy, op.operation, q, value))
				}
			}
			if (!value) {
				out.addAll(separateUnder(policy, env, control.id))
				for (op in nested) {
					out.addAll(separateUnder(policy, env, op.id))
				}
			}
			out
		}
		is Control.OperationSwitch -> {
			val out = ArrayList<V3Decision>()
			val purposes = control.purposes.ifEmpty { consentPurposes(policy, control.operation) }
			for (q in purposes) {
				out.add(makeDecision(policy, control.operation, q, value))
			}
			if (!value) {
				out.addAll(separateUnder(policy, env, control.id))
			}
			out
		}
		is Control.SeparateSwitch -> {
			val q = control.purposes.firstOrNull() ?: return emptyList()
			listOf(makeDecision(policy, control.operation, q, value, control.activity))
		}
		else -> emptyList()
	}

private fun isDisabled(control: Control): Boolean =
	when (control) {
		is Control.OperationSwitch -> control.disabled
		is Control.SeparateSwitch -> control.disabled
		is Control.ConsentStep -> control.disabled
		else -> false
	}

private fun isPreselected(control: Control): Boolean =
	when (control) {
		is Control.PurposeSwitch -> control.preselected == true
		is Control.OperationSwitch -> control.preselected == true
		else -> false
	}

private fun hasOperationSwitches(env: Envelope, purposeId: String): Boolean =
	env.controls.any { it is Control.OperationSwitch && it.parent == purposeId }

private fun preselectedDecisions(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	excluded: Set<String>,
): List<V3Decision> {
	val out = ArrayList<V3Decision>()
	for (control in env.controls) {
		if (control.id in excluded ||
			isDisabled(control) ||
			controlSwitchValue(control) != SwitchValue.Unanswered ||
			!isPreselected(control)
		) {
			continue
		}
		if (control is Control.PurposeSwitch && hasOperationSwitches(env, control.id)) {
			continue
		}
		out.addAll(switchDecisions(policy, state, env, control, true))
	}
	return out
}

/** Leaves out expanding decisions covered by refusals of the same save. */
internal fun dropCoveredByRefusals(
	policy: ResolvedPolicy,
	expanding: List<V3Decision>,
	off: List<V3Decision>,
): List<V3Decision> {
	if (expanding.isEmpty() || off.isEmpty()) return expanding.toList()
	val offKeys = off.map(::decisionKeyOf).toHashSet()
	val ordinaryOff = off.filter { it.activity == null }
	return expanding.filter { d ->
		decisionKeyOf(d) !in offKeys &&
			ordinaryOff.none { r -> restrictionCovers(policy, r.operation, d.operation) }
	}
}

private fun defersToOperationSwitches(
	policy: ResolvedPolicy,
	env: Envelope,
	control: Control,
): Boolean {
	if (control !is Control.PurposeSwitch) return false
	val q = control.purposes.firstOrNull() ?: return false
	return grantGranularity(policy, q) == GrantGranularity.OPERATION &&
		hasOperationSwitches(env, control.id)
}

/**
 * Whether [SessionState.refusals] already holds a standing (not aged-out) refusal in
 * `control.scope` covering `control` (for instance recorded after a captured view was
 * taken, or on a parent purpose before a new service was added to that purpose).
 */
private fun alreadyRefusedInState(
	policy: ResolvedPolicy,
	state: SessionState,
	control: Control,
	at: String? = null,
): Boolean {
	fun standing(r: Refusal): Boolean = at == null || !canResolicit(r.at, policy, at)
	val scope = control.scope
	return when (control) {
		is Control.PurposeSwitch ->
			state.refusals.any { r ->
				r.scope == scope && r.activity == null && r.target == control.id && standing(r)
			}
		is Control.OperationSwitch -> {
			val purposeKeys = HashSet<String>(control.purposes.size + 1)
			for (q in control.purposes) {
				purposeKeys.add(syntheticKey(q))
			}
			purposeKeys.add(control.parent)
			state.refusals.any { r ->
				r.scope == scope &&
					r.activity == null &&
					(r.target == control.operation || r.target in purposeKeys) &&
					standing(r)
			}
		}
		is Control.SeparateSwitch -> {
			val purpose = control.purposes.firstOrNull() ?: return false
			val purposeKey = syntheticKey(purpose)
			state.refusals.any { r ->
				r.scope == scope &&
					((r.activity == control.activity &&
						r.target == control.operation &&
						r.purpose == purpose) ||
						(r.activity == null &&
							(r.target == control.operation || r.target == purposeKey))) &&
					standing(r)
			}
		}
		else -> false
	}
}

private fun isSyntheticOperation(policy: ResolvedPolicy, key: String): Boolean =
	policy.index.operations[key]?.synthetic == true

/**
 * Whether [policy] has any site operation with an ordinary (non-separate)
 * consent constraint for [purpose]. Purposes shown only as containers for
 * separate switches or synthetic operations have none.
 */
private fun hasOrdinaryConsentForPurpose(policy: ResolvedPolicy, purpose: Purpose): Boolean =
	policy.operations.any { op ->
		!op.synthetic &&
			policy.index.constraints[op.key].orEmpty().any { c ->
				c.purpose == purpose && c.requirement == Requirement.CONSENT && !c.separate
			}
	}

private fun isUntouchedSwitchKind(control: Control): Boolean =
	control is Control.PurposeSwitch ||
		control is Control.OperationSwitch ||
		control is Control.SeparateSwitch

private fun excludedOperationKeys(env: Envelope, excluded: Set<String>): Set<String> {
	val out = HashSet<String>()
	for (control in env.controls) {
		if (control is Control.OperationSwitch && control.id in excluded) {
			out.add(control.operation)
		}
	}
	return out
}

private fun isUntouchedOffSwitch(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control,
	excluded: Set<String>,
	excludedOperations: Set<String>,
	at: String? = null,
): Boolean {
	if (!isUntouchedSwitchKind(control) ||
		control.id in excluded ||
		isDisabled(control) ||
		controlSwitchValue(control) != SwitchValue.Unanswered ||
		isPreselected(control)
	) {
		return false
	}
	if (defersToOperationSwitches(policy, env, control)) {
		return false
	}
	if (control is Control.OperationSwitch &&
		(control.parent in excluded || control.operation in excludedOperations)
	) {
		return false
	}
	return !alreadyRefusedInState(policy, state, control, at)
}

private fun refusalDecisionsForControl(
	policy: ResolvedPolicy,
	control: Control,
): List<V3Decision> =
	when (control) {
		is Control.PurposeSwitch -> {
			val q = control.purposes.firstOrNull()
			if (q != null && hasOrdinaryConsentForPurpose(policy, q)) {
				listOf(makeDecision(policy, syntheticKey(q), q, false))
			} else {
				emptyList()
			}
		}
		is Control.OperationSwitch -> {
			if (isSyntheticOperation(policy, control.operation)) {
				emptyList()
			} else {
				consentPurposes(policy, control.operation).map { q ->
					makeDecision(policy, control.operation, q, false)
				}
			}
		}
		is Control.SeparateSwitch -> {
			val q = control.purposes.firstOrNull()
			if (q == null || isSyntheticOperation(policy, control.operation)) {
				emptyList()
			} else {
				listOf(makeDecision(policy, control.operation, q, false, control.activity))
			}
		}
		else -> emptyList()
	}

/**
 * Refusal decisions for untouched enabled consent switches that are off and
 * unanswered (`value == SwitchValue.Unanswered` and not `preselected`). Each switch
 * is refused at its own level: per-operation switches refuse the operation,
 * per-purpose switches refuse the purpose, and separate switches refuse their
 * separate constraint.
 */
private fun untouchedRefusalDecisions(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	excluded: Set<String>,
	at: String? = null,
): List<V3Decision> {
	val excludedOperations = excludedOperationKeys(env, excluded)
	val out = ArrayList<V3Decision>()
	for (control in env.controls) {
		if (isUntouchedOffSwitch(policy, state, env, control, excluded, excludedOperations, at)) {
			out.addAll(refusalDecisionsForControl(policy, control))
		}
	}
	return out
}

/**
 * `save`: switches turned off become `refuse`/`withdraw`, turned on become `grant`; restrictive first.
 * When [includeUntouched] is true (default for settings save), untouched enabled consent switches with
 * `value == SwitchValue.Unanswered` are also saved at their own level: preselected switches are granted,
 * and off switches without a standing refusal are refused, matching what the screen shows.
 */
internal fun saveActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	draft: Map<String, Boolean>,
	controlId: String = "save",
	includeUntouched: Boolean = controlId == "save",
	excludedUntouched: Set<String> = draft.keys,
	at: String? = null,
): List<ActDraft> {
	val off = ArrayList<V3Decision>()
	val coveringOff = ArrayList<V3Decision>()
	val on = ArrayList<V3Decision>()
	val objectOff = ArrayList<ActDraft>()
	val objectOn = ArrayList<ActDraft>()
	for ((id, value) in draft) {
		val control = env.controls.firstOrNull { it.id == id } ?: continue
		if (isDisabled(control)) continue
		if (control is Control.ObjectionSwitch) {
			if (value == control.value) continue
			(if (value) objectOn else objectOff).addAll(objectionActs(control, value))
			continue
		}
		val current = controlSwitchValue(control)
		if (current != null && current != SwitchValue.Unanswered && value == (current == SwitchValue.On)) {
			if (!value) {
				coveringOff.addAll(switchDecisions(policy, state, env, control, false))
			}
			continue
		}
		val decisions = switchDecisions(policy, state, env, control, value)
		if (value) {
			on.addAll(decisions)
		} else {
			off.addAll(decisions)
			coveringOff.addAll(decisions)
		}
	}
	if (includeUntouched) {
		val untouchedRefusals = untouchedRefusalDecisions(policy, state, env, excludedUntouched, at)
		off.addAll(untouchedRefusals)
		coveringOff.addAll(untouchedRefusals)
	}
	val candidates =
		if (includeUntouched) {
			on + preselectedDecisions(policy, state, env, excludedUntouched)
		} else {
			on
		}
	val keptOn = dropCoveredByRefusals(policy, candidates, coveringOff)
	return restrictiveActs(state, env, off, controlId) + objectOff + grantAct(keptOn, controlId) + objectOn
}

/**
 * Repeat save for adapter-only changes (such as TCF choices when no mapped category
 * changed): one act repeating the granted switches, or the refused ones when none is
 * granted, so the command carries the new adapter record. `repeatSaveActs` in
 * commands.model.ts.
 */
internal fun repeatSaveActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	draft: Map<String, Boolean>,
	controlId: String = "save",
): List<ActDraft> {
	val on = ArrayList<V3Decision>()
	val off = ArrayList<V3Decision>()
	for ((id, value) in draft) {
		val control = env.controls.firstOrNull { it.id == id } ?: continue
		if (isDisabled(control)) continue
		(if (value) on else off).addAll(switchDecisions(policy, state, env, control, value))
	}
	if (on.isNotEmpty()) return grantAct(on, controlId)
	if (off.isEmpty()) return emptyList()
	val refused = uniqueDecisions(off.map { it.copy(value = false) })
	return listOf(
		ActDraft(
			action = Action.REFUSE,
			control = controlId,
			decisions = refused,
			target = decisionsTarget(refused),
		),
	)
}

/** An objection switch: off sends `object`, on sends `lift`. */
internal fun objectionActs(control: Control.ObjectionSwitch, value: Boolean): List<ActDraft> =
	listOf(
		ActDraft(
			action = if (value) Action.OPT_BACK_IN else Action.OBJECT,
			control = control.id,
			target = operationTarget(control.operation),
		),
	)

/** A joint-consent step: grant or refuse by the step's actor. */
internal fun consentStepActs(
	policy: ResolvedPolicy,
	control: Control.ConsentStep,
	value: Boolean,
): List<ActDraft> {
	val q = control.purposes.firstOrNull() ?: return emptyList()
	val operation = if (control.parent.startsWith("op:")) control.operation else syntheticKey(q)
	val d = makeDecision(policy, operation, q, value)
	return if (value) {
		grantAct(listOf(d), control.id)
	} else {
		listOf(
			ActDraft(
				action = Action.REFUSE,
				control = control.id,
				decisions = listOf(d),
				target = decisionsTarget(listOf(d)),
			),
		)
	}
}

/** Whether a right is a limit right (every activity is `sensitive-use`). */
internal fun isLimitRight(policy: ResolvedPolicy, right: String): Boolean {
	val activities = policy.rights.firstOrNull { it.id == right }?.activities ?: return false
	return activities.isNotEmpty() && activities.all { it == Activity.SENSITIVE_USE }
}

/** A right link: `opt-out` / `limit` of the right. */
internal fun exerciseRightActs(policy: ResolvedPolicy, control: Control, right: String): List<ActDraft> =
	listOf(
		ActDraft(
			action = if (isLimitRight(policy, right)) Action.LIMIT else Action.OPT_OUT,
			control = control.id,
			right = right,
			target = "right:$right",
		),
	)

/** A right lift step (`step` only when the right lifts in two steps). */
internal fun liftRightActs(control: Control, right: String, step: Int? = null): List<ActDraft> =
	listOf(
		ActDraft(
			action = Action.OPT_BACK_IN,
			control = control.id,
			right = right,
			step = step,
			target = "right:$right",
		),
	)

private fun hasGrantedSiteOperation(env: Envelope, purpose: Purpose): Boolean {
	val purposeId = syntheticKey(purpose)
	return env.controls.any { control ->
		when (control) {
			is Control.OperationSwitch -> control.parent == purposeId && control.value == SwitchValue.On
			is Control.SeparateSwitch -> purpose in control.purposes && control.value == SwitchValue.On
			is Control.ConsentStep -> purpose in control.purposes && control.value == SwitchValue.On
			else -> false
		}
	}
}

/** `close` / `continue`: one `prompt.dismissed`, refusing unanswered targets when the duty says so. */
internal fun dismissActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	how: String,
): List<ActDraft> {
	val actionDuty = if (how == "close") env.onClose else env.onContinue
	if (actionDuty != com.inth.core.policies.DismissAction.REFUSE) {
		return listOf(ActDraft(action = Action.DISMISS, control = how, target = "prompt"))
	}
	val reject = env.controls.filterIsInstance<Control.RejectAll>().firstOrNull()
	val decisions =
		if (reject == null) {
			emptyList()
		} else {
			rejectAllActs(policy, state, env, reject)
				.flatMap { it.decisions.orEmpty() }
				.filter { d ->
					if (currentValue(state, env, d) != SwitchValue.Unanswered) {
						false
					} else if (
						d.activity == null &&
						d.operation.startsWith(PURPOSE_PREFIX) &&
						grantGranularity(policy, d.purpose) == GrantGranularity.OPERATION &&
						hasGrantedSiteOperation(env, d.purpose)
					) {
						false
					} else {
						true
					}
				}
		}
	if (decisions.isEmpty()) {
		return listOf(ActDraft(action = Action.DISMISS, control = how, target = "prompt"))
	}
	return listOf(ActDraft(action = Action.REFUSE, control = how, decisions = decisions, target = "prompt"))
}
