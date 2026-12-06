package com.inth.core.policies

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Layer where a UI control appears. */
public enum class ControlLayer(public val wire: String) {
	FIRST("first"),
	SETTINGS("settings");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): ControlLayer =
			byWire[value] ?: throw PolicyDecodeException("Unknown control layer: $value")
	}
}

/** Control prominence weight (`equal` when `equalProminence` duty applies). */
public enum class ControlWeight(public val wire: String) {
	EQUAL("equal");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): ControlWeight =
			byWire[value] ?: throw PolicyDecodeException("Unknown control weight: $value")
	}
}

/** Reason a switch control is locked/disabled in the UI. */
public enum class LockReason(public val wire: String) {
	EXEMPT("exempt"),
	RIGHT_EXERCISED("right-exercised"),
	SIGNAL_ACTIVE("signal-active"),
	PROHIBITED("prohibited"),
	NEEDS_GUARDIAN("needs-guardian");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): LockReason =
			byWire[value] ?: throw PolicyDecodeException("Unknown lock reason: $value")
	}
}

/** Initial state of a toggleable consent switch in an [Envelope]. */
public sealed class SwitchValue {
	/** Switch is currently on (valid grant or no objection). */
	public data object On : SwitchValue()

	/** Switch is currently off (refused or objected). */
	public data object Off : SwitchValue()

	/** Switch has no current decision (unanswered, expired/invalidated grant, or aged-out refusal). */
	public data object Unanswered : SwitchValue()
}

/** Operations and purposes targeted by an `accept-all` or `reject-all` control. */
public data class ControlTargets(
	val operations: List<String>,
	val purposes: List<Purpose>,
)

/** Notice reference carried by an `acknowledge` or `links:settings` control. */
public data class ControlNotice(
	val id: String,
	val version: String,
)

/** Language configuration exposed on an [Envelope]. */
public data class EnvelopeLanguages(
	val default: String?,
	val offer: List<String>,
)

/**
 * One UI control emitted by [envelope].
 *
 * Each subclass corresponds to one wire `kind` from the TypeScript engine.
 */
public sealed class Control(public val kind: String) {
	public abstract val id: String
	public abstract val layer: ControlLayer
	public abstract val group: String
	public abstract val required: Boolean
	public abstract val locked: Boolean
	public abstract val scope: Scope
	public abstract val viewRevision: String

	/** Primary accept-all action granting eligible ordinary consent targets. */
	public data class AcceptAll(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val weight: ControlWeight? = null,
		val grants: ControlTargets,
	) : Control("accept-all")

	/** Primary or settings reject-all action refusing all consent targets in scope. */
	public data class RejectAll(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val weight: ControlWeight? = null,
		val refuses: ControlTargets,
	) : Control("reject-all")

	/** Link opening the settings layer (optionally delivering the settings-link notice). */
	public data class SettingsLink(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val notice: ControlNotice? = null,
	) : Control("settings-link")

	/** Purpose-level consent switch in the settings layer. */
	public data class PurposeSwitch(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val purposes: List<Purpose>,
		val value: SwitchValue,
		val preselected: Boolean? = null,
	) : Control("purpose-switch")

	/** Per-operation consent switch in the settings layer. */
	public data class OperationSwitch(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val disabled: Boolean,
		val lockReason: LockReason? = null,
		val operation: String,
		val parent: String,
		val purposes: List<Purpose>,
		val requirement: Requirement? = null,
		val value: SwitchValue,
		val vendor: String?,
		val preselected: Boolean? = null,
	) : Control("operation-switch")

	/** Separate consent switch for one `(operation, purpose, activity, actor)` constraint. */
	public data class SeparateSwitch(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val activity: Activity,
		val actor: Actor,
		val disabled: Boolean,
		val lockReason: LockReason? = null,
		val operation: String,
		val parent: String,
		val purposes: List<Purpose>,
		val requirement: Requirement,
		val value: SwitchValue,
	) : Control("separate-switch")

	/** Joint-consent actor step control for a non-`person` required actor. */
	public data class ConsentStep(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val actor: Actor,
		val disabled: Boolean,
		val lockReason: LockReason? = null,
		val operation: String,
		val parent: String,
		val purposes: List<Purpose>,
		val requirement: Requirement,
		val value: SwitchValue,
	) : Control("consent-step")

	/** Objection switch for an objectable site operation. */
	public data class ObjectionSwitch(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val operation: String,
		val value: Boolean,
		val vendor: String?,
	) : Control("objection-switch")

	/** Statutory right link (or grouped alternative right link). */
	public data class RightLink(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val alternativeGroup: String? = null,
		val exercised: List<String>,
		val icon: RightIcon? = null,
		val rights: List<String>,
		val titles: Map<String, String>,
	) : Control("right-link")

	/** Persistent link to the Notice at Collection. */
	public data class NoticeAtCollectionLink(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
	) : Control("notice-at-collection-link")

	/** Acknowledgement button on a notice-only first layer. */
	public data class Acknowledge(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
		val notice: ControlNotice,
	) : Control("acknowledge")

	/** Optional close control offered when the place's presentation sets `close: true`. */
	public data class Close(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
	) : Control("close")

	/** Statutory indicator shown when a privacy signal (such as GPC) is honored/present. */
	public data class SignalStatus(
		override val id: String,
		override val layer: ControlLayer,
		override val group: String,
		override val required: Boolean,
		override val locked: Boolean,
		override val scope: Scope,
		override val viewRevision: String,
	) : Control("signal-status")
}

/** View parameters passed to [envelope]. */
public data class ViewContext(
	val scope: Scope,
	val viewRevision: String? = null,
	val signalsPresent: Boolean? = null,
)

/** Inputs required to compute the UI [Envelope] at instant [at]. */
public data class EnvelopeInput(
	val policy: ResolvedPolicy,
	val state: SessionState,
	val delivered: Deliveries,
	val at: String,
	val view: ViewContext,
	val semantics: List<String>? = null,
	val choicePurposes: List<Purpose>? = null,
)

/**
 * UI envelope computed by [envelope]: first-layer mode, presentation layout, controls and
 * their initial states, shown notice versions, and its typed canonical digest [hash].
 */
public data class Envelope(
	val engine: String,
	val firstLayer: FirstLayer,
	val container: Container,
	val edgeStyle: EdgeStyle,
	val blocking: Boolean,
	val rejectOnFirstLayer: Boolean,
	val equalProminence: Boolean,
	val onClose: DismissAction,
	val onContinue: DismissAction,
	val controls: List<Control>,
	val languages: EnvelopeLanguages,
	val notices: List<String>,
	val hash: String,
) {
	/** Encodes this envelope into canonical JSON form. */
	internal fun toJsonElement(): JsonObject = encodeEnvelope(this)
}

// ---------------------------------------------------------------------------
// Envelope computation

private fun siteOperations(input: GateInput): List<ResolvedOperation> =
	input.policy.operations.filter { !it.synthetic }

private fun constraintsOf(input: GateInput, key: String): List<Constraint> =
	input.policy.index.constraints[key].orEmpty()

private fun constraintMet(input: GateInput, op: ResolvedOperation, c: Constraint): Boolean =
	constraintReasons(input, op, c).reasons.isEmpty()

private fun unmetConsent(input: GateInput, op: ResolvedOperation): List<Constraint> =
	constraintsOf(input, op.key).filter { c -> c.requirement == Requirement.CONSENT && !constraintMet(input, op, c) }

internal fun rememberedRefusal(input: GateInput, op: ResolvedOperation): Boolean {
	val targets = HashSet<String>(op.purposes.size + 1)
	targets.add(op.key)
	for (q in op.purposes) targets.add(syntheticKey(q))
	val separate = constraintsOf(input, op.key).filter { it.requirement == Requirement.CONSENT && it.separate }
	return input.state.refusals.any { r ->
		val answers =
			if (r.activity == null) {
				r.target in targets
			} else {
				r.target == op.key && separate.any { c -> c.purpose == r.purpose && c.activity == r.activity }
			}
		answers && !canResolicit(r.at, input.policy, input.at)
	}
}

private fun othersSatisfiable(input: GateInput, op: ResolvedOperation): Boolean {
	if (blockedByRestrictions(input, op.key).isNotEmpty()) return false
	return constraintsOf(input, op.key).all { c ->
		when (c.requirement) {
			Requirement.PROHIBITED -> false
			Requirement.CAN_OBJECT -> constraintReasons(input, op, c).reasons.none { it is GateReason.Objected }
			else -> true
		}
	}
}

internal fun grantable(input: GateInput, op: ResolvedOperation): Boolean =
	unmetConsent(input, op).isNotEmpty() && othersSatisfiable(input, op) && !rememberedRefusal(input, op)

private fun noticeOutstanding(input: GateInput, op: ResolvedOperation): Boolean =
	constraintsOf(input, op.key).any { c ->
		(c.requirement == Requirement.NOTICE || c.requirement == Requirement.CAN_OBJECT) &&
			constraintReasons(input, op, c).reasons.any { r ->
				r is GateReason.NoticeUndelivered && r.notice != SETTINGS_LINK_NOTICE
			}
	}

private fun layerRank(layer: FirstLayer): Int =
	when (layer) {
		FirstLayer.NONE -> 0
		FirstLayer.NOTICE -> 1
		FirstLayer.CHOICE -> 2
	}

private fun effectiveChoicePurposes(input: GateInput): Set<Purpose>? {
	val choicePurposes = input.choicePurposes ?: return null
	if (!input.policy.operations.all { isSyntheticKey(it.key) } ||
		input.policy.adapters?.any { it.kind == AdapterKind.IAB_TCF } == true
	) {
		return null
	}
	val allowed = LinkedHashSet<Purpose>()
	allowed.add(Purpose.NECESSARY)
	allowed.addAll(choicePurposes)
	return allowed
}

private fun inChoiceScope(op: ResolvedOperation, choiceSet: Set<Purpose>?): Boolean =
	choiceSet == null || op.purposes.any { it in choiceSet }

private fun hasRememberedChoiceRefusal(input: GateInput, choiceSet: Set<Purpose>): Boolean =
	input.state.refusals.any { r ->
		if (r.migrated == true || r.activity != null || !isSyntheticKey(r.target)) {
			return@any false
		}
		val purpose = Purpose.fromWireOrNull(r.target.removePrefix("purpose:")) ?: return@any false
		purpose != Purpose.NECESSARY &&
			purpose in choiceSet &&
			!canResolicit(r.at, input.policy, input.at)
	}

internal fun firstLayer(input: GateInput): FirstLayer {
	val site = siteOperations(input)
	val choiceSet = effectiveChoicePurposes(input)
	val choiceOps = if (choiceSet == null) site else site.filter { inChoiceScope(it, choiceSet) }
	val choiceSuppressed = choiceSet != null && hasRememberedChoiceRefusal(input, choiceSet)
	val needsChoice = !choiceSuppressed && choiceOps.any { grantable(input, it) }
	val needsNotice = site.any { noticeOutstanding(input, it) } ||
		input.policy.operations.any { !collectionNoticeDelivered(input, it.key) }
	var layer =
		when {
			needsChoice -> FirstLayer.CHOICE
			needsNotice -> FirstLayer.NOTICE
			else -> FirstLayer.NONE
		}
	val floor = input.policy.settings.firstLayerFloor ?: FirstLayer.NONE
	val effectiveFloor =
		if (choiceSet != null && floor == FirstLayer.CHOICE && !needsChoice) {
			if (needsNotice) FirstLayer.NOTICE else FirstLayer.NONE
		} else {
			floor
		}
	val outstanding = site.any { op ->
		!rememberedRefusal(input, op) &&
			othersSatisfiable(input, op) &&
			((!choiceSuppressed && inChoiceScope(op, choiceSet) && grantable(input, op)) ||
				noticeOutstanding(input, op) ||
				!collectionNoticeDelivered(input, op.key))
	}
	if (outstanding && layerRank(effectiveFloor) > layerRank(layer)) {
		layer = effectiveFloor
	}
	return layer
}

private fun lockReason(input: GateInput, op: ResolvedOperation): LockReason? {
	val blocked = blockedByRestrictions(input, op.key)
	if (blocked.any { it is GateReason.RightExercised }) return LockReason.RIGHT_EXERCISED
	if (blocked.isNotEmpty()) return LockReason.SIGNAL_ACTIVE
	if (constraintsOf(input, op.key).any { it.requirement == Requirement.PROHIBITED }) return LockReason.PROHIBITED
	return null
}

private fun grantCurrent(input: GateInput, grant: Grant, purposes: List<Purpose>): Boolean {
	val policy = input.policy
	val deadline = pickExact(grant.at, policy.settings.consentMax.orEmpty(), DeadlinePick.EARLIEST)
	if (deadline != null && compareToExact(input.at, deadline) >= 0) {
		return false
	}
	val invalidate = policy.settings.invalidateGrantsBefore ?: return true
	return purposes.all { q ->
		val before = invalidate[q]
		before == null || compareInstants(grant.at, before) > 0
	}
}

private fun switchValue(
	input: GateInput,
	target: String,
	purpose: Purpose? = null,
	activity: Activity? = null,
	by: Actor? = null,
): SwitchValue {
	val state = input.state
	val scope = input.scope
	val separate = activity != null

	var bestGrant: Grant? = null
	var bestRefusal: Refusal? = null
	var bestSeq = Int.MIN_VALUE
	var bestIsGrant = false

	for (g in state.grants) {
		val sameTarget = g.scope == scope &&
			g.target == target &&
			g.activity == activity &&
			(!separate || g.purpose == purpose)
		if (!sameTarget) continue
		val actorOk = by == null || (if (by == Actor.GUARDIAN) g.by == GrantBy.GUARDIAN else g.by == GrantBy.SUBJECT)
		if (!actorOk) continue
		if (g.seq > bestSeq) {
			bestSeq = g.seq
			bestGrant = g
			bestRefusal = null
			bestIsGrant = true
		}
	}

	for (r in state.refusals) {
		val sameTarget = r.scope == scope &&
			r.target == target &&
			r.activity == activity &&
			(!separate || r.purpose == purpose)
		val parentRefusal = separate &&
			r.scope == scope &&
			r.activity == null &&
			(r.target == target || (purpose != null && r.target == syntheticKey(purpose)))
		if (!sameTarget && !parentRefusal) continue
		if (r.seq > bestSeq) {
			bestSeq = r.seq
			bestGrant = null
			bestRefusal = r
			bestIsGrant = false
		}
	}

	if (bestSeq == Int.MIN_VALUE) return SwitchValue.Unanswered
	if (!bestIsGrant) {
		val latestRefusal = bestRefusal ?: return SwitchValue.Unanswered
		return if (canResolicit(latestRefusal.at, input.policy, input.at)) {
			SwitchValue.Unanswered
		} else {
			SwitchValue.Off
		}
	}
	val latest = bestGrant ?: return SwitchValue.Unanswered
	val purposes =
		when {
			purpose != null -> listOf(purpose)
			isSyntheticKey(target) -> listOfNotNull(Purpose.fromWireOrNull(target.removePrefix("purpose:")))
			else -> input.policy.index.operations[target]?.purposes.orEmpty()
		}
	return if (grantCurrent(input, latest, purposes)) SwitchValue.On else SwitchValue.Unanswered
}

private fun acceptAllMeets(c: Constraint): Boolean = !c.separate && c.grantBy != Actor.GUARDIAN

private fun addChoiceControls(
	controls: MutableList<Control>,
	input: GateInput,
	scope: Scope,
	viewRevision: String,
	layer: FirstLayer,
) {
	if (layer != FirstLayer.CHOICE) return
	val settings = input.policy.settings
	val acceptOps = LinkedHashSet<String>()
	val acceptPurposes = LinkedHashSet<Purpose>()
	val refuseOps = LinkedHashSet<String>()
	val refusePurposes = LinkedHashSet<Purpose>()
	val operationPurposes = LinkedHashSet<Purpose>()
	val choiceSet = effectiveChoicePurposes(input)
	val siteOps =
		if (choiceSet == null) siteOperations(input) else siteOperations(input).filter { inChoiceScope(it, choiceSet) }

	for (op in siteOps) {
		fun perPurpose(c: Constraint): Boolean =
			isSyntheticKey(op.key) || grantGranularity(input.policy, c.purpose) == GrantGranularity.PURPOSE

		for (c in constraintsOf(input, op.key)) {
			if (c.requirement != Requirement.CONSENT) continue
			refusePurposes.add(c.purpose)
			if (!perPurpose(c)) refuseOps.add(op.key)
		}
		val unmet = unmetConsent(input, op)
		if (unmet.isEmpty() || !othersSatisfiable(input, op) || rememberedRefusal(input, op)) {
			continue
		}
		val ordinary = unmet.filter { !it.separate }
		if (ordinary.isEmpty() || ordinary.any { !acceptAllMeets(it) }) {
			continue
		}
		for (c in ordinary) {
			if (perPurpose(c)) {
				acceptPurposes.add(c.purpose)
			} else {
				acceptOps.add(op.key)
				operationPurposes.add(c.purpose)
			}
		}
	}
	for (q in operationPurposes) {
		val purposeSiteOps = siteOps.filter { op ->
			!isSyntheticKey(op.key) &&
				constraintsOf(input, op.key).any { c ->
					c.purpose == q && c.requirement == Requirement.CONSENT
				} &&
				siteOperationBlockReason(input, op.key) == null
		}
		val allCovered =
			purposeSiteOps.isNotEmpty() &&
				purposeSiteOps.all { op ->
					val opConstraints = constraintsOf(input, op.key)
					val consentForQ = opConstraints.filter { c ->
						c.purpose == q && c.requirement == Requirement.CONSENT
					}
					if (op.key in acceptOps) {
						consentForQ.all { c -> !c.separate || constraintMet(input, op, c) }
					} else {
						othersSatisfiable(input, op) &&
							!migratedDenial(input.state, op, opConstraints) &&
							consentForQ.all { c -> constraintMet(input, op, c) }
					}
				}
		if (allCovered) {
			acceptPurposes.add(q)
		}
	}
	if (choiceSet != null &&
		acceptOps.isEmpty() &&
		acceptPurposes.isEmpty() &&
		refuseOps.isEmpty() &&
		refusePurposes.isEmpty()
	) {
		return
	}

	val weight = if (settings.equalProminence == true) ControlWeight.EQUAL else null
	controls.add(
		Control.AcceptAll(
			id = "accept-all",
			layer = ControlLayer.FIRST,
			group = "primary",
			required = true,
			locked = false,
			scope = scope,
			viewRevision = viewRevision,
			weight = weight,
			grants = ControlTargets(
				operations = uniqueSorted(acceptOps),
				purposes = acceptPurposes.sortedWith { a, b -> compareCodeUnits(a.wire, b.wire) },
			),
		),
	)
	val rejectFirst = settings.rejectOnFirstLayer == true
	controls.add(
		Control.RejectAll(
			id = "reject-all",
			layer = if (rejectFirst) ControlLayer.FIRST else ControlLayer.SETTINGS,
			group = "primary",
			required = rejectFirst,
			locked = false,
			scope = scope,
			viewRevision = viewRevision,
			weight = weight,
			refuses = ControlTargets(
				operations = uniqueSorted(refuseOps),
				purposes = refusePurposes.sortedWith { a, b -> compareCodeUnits(a.wire, b.wire) },
			),
		),
	)
}

private fun deniedOperations(input: GateInput): Set<String> =
	siteOperations(input)
		.filter { op -> migratedDenial(input.state, op, constraintsOf(input, op.key)) }
		.map { it.key }
		.toHashSet()

private fun isPurposePreselected(policy: ResolvedPolicy, q: Purpose): Boolean =
	policy.settings.preselected == AllowMode.ALLOWED &&
		q != Purpose.NECESSARY &&
		q in policy.preselected

private fun isOperationPreselected(
	input: GateInput,
	op: ResolvedOperation,
	value: SwitchValue,
	denied: Set<String>,
	reason: LockReason?,
): Boolean =
	value == SwitchValue.Unanswered &&
		reason == null &&
		op.key !in denied &&
		op.purposes.isNotEmpty() &&
		op.purposes.all { p ->
			isPurposePreselected(input.policy, p) &&
				switchValue(input, syntheticKey(p)) == SwitchValue.Unanswered
		}

private fun addSwitchControls(
	controls: MutableList<Control>,
	input: GateInput,
	scope: Scope,
	viewRevision: String,
) {
	val denied = deniedOperations(input)
	fun consentPurposes(op: ResolvedOperation): List<Purpose> =
		op.purposes.filter { p ->
			constraintsOf(input, op.key).any { c -> c.requirement == Requirement.CONSENT && c.purpose == p }
		}

	val choiceSet = effectiveChoicePurposes(input)
	val later = ArrayList<() -> Unit>()
	for (q in Purpose.entries) {
		if (choiceSet != null && q !in choiceSet) continue
		val ops = input.policy.operations.filter { op ->
			(!op.synthetic || op.key == syntheticKey(q)) && (
				constraintsOf(input, op.key).any { c -> c.requirement == Requirement.CONSENT && c.purpose == q } ||
					(op.key in denied && q in op.purposes)
				)
		}
		if (ops.isEmpty()) continue
		val siteOps = ops.filter { !it.synthetic }
		val hasSeparateOnSynthetic = ops.any { op ->
			op.synthetic && constraintsOf(input, op.key).any { it.separate }
		}
		if (siteOps.isEmpty() && !hasSeparateOnSynthetic) continue

		val rawValue = switchValue(input, syntheticKey(q))
		val opControls = ArrayList<Control.OperationSwitch>()
		for (op in ops) {
			val consent = constraintsOf(input, op.key).filter { c ->
				c.requirement == Requirement.CONSENT && c.purpose == q
			}
			val reason = lockReason(input, op)
			val ownSwitch = !op.synthetic &&
				!isSyntheticKey(op.key) &&
				((grantGranularity(input.policy, q) == GrantGranularity.OPERATION && consent.isNotEmpty()) || op.key in denied)
			val entry = "op:${op.key}@${q.wire}"
			if (ownSwitch) {
				val opVal = switchValue(input, op.key)
				val cp = consentPurposes(op)
				opControls.add(
					Control.OperationSwitch(
						id = entry,
						layer = ControlLayer.SETTINGS,
						group = "vendor:${op.vendor ?: ""}",
						required = true,
						locked = false,
						scope = scope,
						viewRevision = viewRevision,
						disabled = reason != null,
						lockReason = reason,
						operation = op.key,
						parent = "purpose:${q.wire}",
						purposes = if (cp.isNotEmpty()) cp else op.purposes,
						requirement = if (consent.isNotEmpty()) Requirement.CONSENT else null,
						value = opVal,
						vendor = op.vendor,
						preselected = if (isOperationPreselected(input, op, opVal, denied, reason)) true else null,
					),
				)
			}
			later.add {
				val parent = if (ownSwitch) entry else "purpose:${q.wire}"
				val steps = LinkedHashMap<String, Constraint>()
				for (c in consent) {
					if (!c.separate) continue
					val base = "sep:${op.key}#${q.wire}#${c.activity.wire}"
					val stepId = if (c.grantBy == Actor.PERSON) base else "$base@${c.grantBy.wire}"
					steps[stepId] = c
				}
				for ((stepId, c) in steps) {
					controls.add(
						Control.SeparateSwitch(
							id = stepId,
							layer = ControlLayer.SETTINGS,
							group = parent,
							required = true,
							locked = false,
							scope = scope,
							viewRevision = viewRevision,
							activity = c.activity,
							actor = c.grantBy,
							disabled = reason != null,
							lockReason = reason,
							operation = op.key,
							parent = parent,
							purposes = listOf(q),
							requirement = Requirement.CONSENT,
							value = switchValue(
								input = input,
								target = op.key,
								purpose = q,
								activity = c.activity,
								by = if (c.grantBy == Actor.PERSON) null else c.grantBy,
							),
						),
					)
				}
				if (!op.synthetic) {
					val actors = consent
						.filter { c -> !c.separate && c.grantBy != Actor.PERSON }
						.map { it.grantBy }
						.distinct()
						.sortedWith { a, b -> compareCodeUnits(a.wire, b.wire) }
					for (actor in actors) {
						controls.add(
							Control.ConsentStep(
								id = "step:${actor.wire}:${op.key}@${q.wire}",
								layer = ControlLayer.SETTINGS,
								group = parent,
								required = true,
								locked = false,
								scope = scope,
								viewRevision = viewRevision,
								actor = actor,
								disabled = reason != null,
								lockReason = reason,
								operation = op.key,
								parent = parent,
								purposes = listOf(q),
								requirement = Requirement.CONSENT,
								value = switchValue(
									input = input,
									target = if (ownSwitch) op.key else syntheticKey(q),
									by = actor,
								),
							),
						)
					}
				}
			}
		}

		var value = rawValue
		if (grantGranularity(input.policy, q) == GrantGranularity.OPERATION && opControls.isNotEmpty()) {
			val enabledOpControls = opControls.filter { !it.disabled }
			if (enabledOpControls.isNotEmpty()) {
				value = when {
					enabledOpControls.all { it.value == SwitchValue.On } -> SwitchValue.On
					enabledOpControls.all { it.value == SwitchValue.Off } -> SwitchValue.Off
					enabledOpControls.all { it.value == SwitchValue.Unanswered } ->
						if (rawValue == SwitchValue.Off) SwitchValue.Off else SwitchValue.Unanswered
					else -> SwitchValue.Unanswered
				}
			}
		}

		val purposePreselected =
			if (opControls.isNotEmpty()) {
				value == SwitchValue.Unanswered && opControls.all { it.preselected == true }
			} else {
				value == SwitchValue.Unanswered && isPurposePreselected(input.policy, q)
			}
		controls.add(
			Control.PurposeSwitch(
				id = "purpose:${q.wire}",
				layer = ControlLayer.SETTINGS,
				group = "purpose:${q.wire}",
				required = true,
				locked = false,
				scope = scope,
				viewRevision = viewRevision,
				purposes = listOf(q),
				value = value,
				preselected = if (purposePreselected) true else null,
			),
		)
		controls.addAll(opControls)
	}
	for (run in later) run()
}

private fun addObjectionControls(
	controls: MutableList<Control>,
	input: GateInput,
	scope: Scope,
	viewRevision: String,
) {
	val layer =
		if (input.policy.settings.objectionPlacement == ObjectionPlacement.FIRST_LAYER) {
			ControlLayer.FIRST
		} else {
			ControlLayer.SETTINGS
		}
	for (op in siteOperations(input)) {
		if (constraintsOf(input, op.key).none { it.requirement == Requirement.CAN_OBJECT }) continue
		val isObjected = input.state.objections.any { o ->
			o.operation == op.key || op.purposes.any { q -> o.operation == syntheticKey(q) }
		}
		controls.add(
			Control.ObjectionSwitch(
				id = "object:${op.key}",
				layer = layer,
				group = "objections",
				required = true,
				locked = false,
				scope = scope,
				viewRevision = viewRevision,
				operation = op.key,
				value = !isObjected,
				vendor = op.vendor,
			),
		)
	}
}

private fun buildRightControls(
	input: GateInput,
	scope: Scope,
	viewRevision: String,
): List<Control.RightLink> {
	fun exercised(rightId: String): Boolean =
		input.state.rights.any { r -> r.right == rightId } ||
			input.state.signals.any { s ->
				s.right == rightId &&
					s.optedBackInAt == null &&
					input.policy.signals.any { b -> b.activity == s.activity && b.right == s.right }
			}

	val groups = LinkedHashMap<String, MutableList<ResolvedRight>>()
	for (right in input.policy.rights) {
		val key = right.alternativeGroup ?: right.id
		groups.getOrPut(key) { ArrayList() }.add(right)
	}
	val out = ArrayList<Control.RightLink>(groups.size)
	val sortedEntries = groups.entries.sortedWith { a, b -> compareCodeUnits(a.key, b.key) }
	for ((key, rights) in sortedEntries) {
		val first = rights.firstOrNull() ?: continue
		val hasFirstLayer = rights.any { r -> RightPlacement.FIRST_LAYER in r.placement }
		out.add(
			Control.RightLink(
				id = if (first.alternativeGroup != null) "right-group:$key" else "right:$key",
				layer = if (hasFirstLayer) ControlLayer.FIRST else ControlLayer.SETTINGS,
				group = "rights",
				required = true,
				locked = true,
				scope = scope,
				viewRevision = viewRevision,
				alternativeGroup = first.alternativeGroup,
				exercised = rights.filter { exercised(it.id) }.map { it.id },
				icon = first.icon,
				rights = rights.map { it.id },
				titles = first.titles,
			),
		)
	}
	return out
}

/**
 * Computes the UI [Envelope] for [input]: what the visitor must be shown (first layer,
 * container, blocking, controls and their initial values, rights, and notice versions),
 * along with its typed canonical digest.
 */
public fun envelope(input: EnvelopeInput): Envelope {
	val view = input.view
	val policy = input.policy
	val state = input.state
	val settings = policy.settings
	val gateInput = GateInput(
		policy = policy,
		state = state,
		delivered = input.delivered,
		at = input.at,
		scope = view.scope,
		semantics = input.semantics,
		choicePurposes = input.choicePurposes,
	)
	val scope = view.scope
	val viewRevision = view.viewRevision ?: state.revisions[scope]

	val controls = ArrayList<Control>()
	val layer = firstLayer(gateInput)
	addChoiceControls(controls, gateInput, scope, viewRevision, layer)
	addSwitchControls(controls, gateInput, scope, viewRevision)
	addObjectionControls(controls, gateInput, scope, viewRevision)
	val rightControls = buildRightControls(gateInput, scope, viewRevision)

	if (controls.any { it !is Control.AcceptAll && it !is Control.RejectAll } ||
		rightControls.any { it.layer == ControlLayer.SETTINGS }
	) {
		controls.add(
			Control.SettingsLink(
				id = "settings-link",
				layer = ControlLayer.FIRST,
				group = "primary",
				required = true,
				locked = false,
				scope = scope,
				viewRevision = viewRevision,
			),
		)
	}
	controls.addAll(rightControls)

	if (settings.noticeAtCollection == true) {
		controls.add(
			Control.NoticeAtCollectionLink(
				id = NOTICE_AT_COLLECTION_ID,
				layer = ControlLayer.FIRST,
				group = "links",
				required = true,
				locked = true,
				scope = scope,
				viewRevision = viewRevision,
			),
		)
	}

	val shown = policy.notices.filter { n ->
		n.scope == scope && (noticeKind(n) != NoticeKind.SETTINGS_LINK || settingsLinkShown(policy, n))
	}
	val link = shown.firstOrNull { noticeKind(it) == NoticeKind.SETTINGS_LINK }
	if (link != null) {
		controls.add(
			Control.SettingsLink(
				id = "links:settings",
				layer = ControlLayer.FIRST,
				group = "links",
				required = true,
				locked = false,
				scope = scope,
				viewRevision = viewRevision,
				notice = ControlNotice(id = link.id, version = link.version),
			),
		)
	}

	val acknowledged = shown.firstOrNull { noticeKind(it) == NoticeKind.FIRST_LAYER }
		?: shown.firstOrNull { noticeKind(it) == NoticeKind.NOTICE_AT_COLLECTION }
	if (layer == FirstLayer.NOTICE && acknowledged != null) {
		controls.add(
			Control.Acknowledge(
				id = "acknowledge",
				layer = ControlLayer.FIRST,
				group = "primary",
				required = true,
				locked = false,
				scope = scope,
				viewRevision = viewRevision,
				notice = ControlNotice(id = acknowledged.id, version = acknowledged.version),
			),
		)
	}

	val signalPresent = view.signalsPresent == true || state.signals.any { it.optedBackInAt == null }
	if (settings.signalStatus == true && signalPresent) {
		controls.add(
			Control.SignalStatus(
				id = "signal-status",
				layer = ControlLayer.FIRST,
				group = "links",
				required = true,
				locked = true,
				scope = scope,
				viewRevision = viewRevision,
			),
		)
	}

	if (layer != FirstLayer.NONE && policy.close) {
		controls.add(
			Control.Close(
				id = "close",
				layer = ControlLayer.FIRST,
				group = "primary",
				required = false,
				locked = false,
				scope = scope,
				viewRevision = viewRevision,
			),
		)
	}

	val notices = uniqueSorted(
		shown
			.filter { n -> n.placement == NoticePlacement.PERSISTENT_LINK || layer != FirstLayer.NONE }
			.map { it.version },
	)
	val body = Envelope(
		engine = ENGINE_VERSION,
		firstLayer = layer,
		container = policy.container,
		edgeStyle = policy.edgeStyle,
		blocking = policy.block && settings.pageBlocking == AllowMode.ALLOWED,
		rejectOnFirstLayer = settings.rejectOnFirstLayer == true,
		equalProminence = settings.equalProminence == true,
		onClose = settings.onClose ?: DismissAction.NOTHING,
		onContinue = settings.onContinue ?: DismissAction.NOTHING,
		controls = controls,
		languages = EnvelopeLanguages(
			default = settings.languageDefault,
			offer = settings.languagesOffer.orEmpty(),
		),
		notices = notices,
		hash = "",
	)
	val hash = digest("envelope", encodeEnvelopeBody(body))
	return body.copy(hash = hash)
}

// ---------------------------------------------------------------------------
// Envelope / Control JSON encoding & decoding

private fun encodeSwitchValue(value: SwitchValue): JsonPrimitive =
	when (value) {
		SwitchValue.On -> JsonPrimitive(true)
		SwitchValue.Off -> JsonPrimitive(false)
		SwitchValue.Unanswered -> JsonPrimitive("unanswered")
	}

private fun decodeSwitchValue(el: JsonElement, ctx: String): SwitchValue {
	val p = el as? JsonPrimitive ?: throw PolicyDecodeException("$ctx must be a boolean or 'unanswered'")
	if (p.isString) {
		if (p.content == "unanswered") return SwitchValue.Unanswered
		throw PolicyDecodeException("$ctx: unknown switch value '${p.content}'")
	}
	return when (p.booleanOrNull) {
		true -> SwitchValue.On
		false -> SwitchValue.Off
		null -> throw PolicyDecodeException("$ctx must be a boolean or 'unanswered'")
	}
}

private fun encodeControlTargets(t: ControlTargets): JsonObject =
	buildJsonObject {
		put("operations", JsonArray(t.operations.map(::JsonPrimitive)))
		put("purposes", JsonArray(t.purposes.map { JsonPrimitive(it.wire) }))
	}

private fun decodeControlTargets(obj: JsonObject, ctx: String): ControlTargets =
	ControlTargets(
		operations = obj.reqStrings("operations", ctx),
		purposes = obj.reqStrings("purposes", ctx).map(Purpose::fromWire),
	)

private fun encodeControlNotice(n: ControlNotice): JsonObject =
	buildJsonObject {
		put("id", n.id)
		put("version", n.version)
	}

private fun decodeControlNotice(obj: JsonObject, ctx: String): ControlNotice =
	ControlNotice(
		id = obj.reqString("id", ctx),
		version = obj.reqString("version", ctx),
	)

internal fun encodeControl(c: Control): JsonObject =
	buildJsonObject {
		put("group", c.group)
		put("id", c.id)
		put("kind", c.kind)
		put("layer", c.layer.wire)
		put("locked", c.locked)
		put("required", c.required)
		put("scope", c.scope.wire)
		put("viewRevision", c.viewRevision)
		when (c) {
			is Control.AcceptAll -> {
				put("grants", encodeControlTargets(c.grants))
				c.weight?.let { put("weight", it.wire) }
			}
			is Control.RejectAll -> {
				put("refuses", encodeControlTargets(c.refuses))
				c.weight?.let { put("weight", it.wire) }
			}
			is Control.SettingsLink -> {
				c.notice?.let { put("notice", encodeControlNotice(it)) }
			}
			is Control.PurposeSwitch -> {
				c.preselected?.let { put("preselected", it) }
				put("purposes", JsonArray(c.purposes.map { JsonPrimitive(it.wire) }))
				put("value", encodeSwitchValue(c.value))
			}
			is Control.OperationSwitch -> {
				put("disabled", c.disabled)
				c.lockReason?.let { put("lockReason", it.wire) }
				put("operation", c.operation)
				put("parent", c.parent)
				c.preselected?.let { put("preselected", it) }
				put("purposes", JsonArray(c.purposes.map { JsonPrimitive(it.wire) }))
				c.requirement?.let { put("requirement", it.wire) }
				put("value", encodeSwitchValue(c.value))
				put("vendor", c.vendor?.let(::JsonPrimitive) ?: JsonNull)
			}
			is Control.SeparateSwitch -> {
				put("activity", c.activity.wire)
				put("actor", c.actor.wire)
				put("disabled", c.disabled)
				c.lockReason?.let { put("lockReason", it.wire) }
				put("operation", c.operation)
				put("parent", c.parent)
				put("purposes", JsonArray(c.purposes.map { JsonPrimitive(it.wire) }))
				put("requirement", c.requirement.wire)
				put("value", encodeSwitchValue(c.value))
			}
			is Control.ConsentStep -> {
				put("actor", c.actor.wire)
				put("disabled", c.disabled)
				c.lockReason?.let { put("lockReason", it.wire) }
				put("operation", c.operation)
				put("parent", c.parent)
				put("purposes", JsonArray(c.purposes.map { JsonPrimitive(it.wire) }))
				put("requirement", c.requirement.wire)
				put("value", encodeSwitchValue(c.value))
			}
			is Control.ObjectionSwitch -> {
				put("operation", c.operation)
				put("value", c.value)
				put("vendor", c.vendor?.let(::JsonPrimitive) ?: JsonNull)
			}
			is Control.RightLink -> {
				c.alternativeGroup?.let { put("alternativeGroup", it) }
				put("exercised", JsonArray(c.exercised.map(::JsonPrimitive)))
				c.icon?.let { put("icon", it.wire) }
				put("rights", JsonArray(c.rights.map(::JsonPrimitive)))
				put("titles", buildJsonObject { for ((lang, text) in c.titles) put(lang, text) })
			}
			is Control.NoticeAtCollectionLink,
			is Control.Close,
			is Control.SignalStatus,
			-> Unit
			is Control.Acknowledge -> {
				put("notice", encodeControlNotice(c.notice))
			}
		}
	}

internal fun decodeControl(obj: JsonObject, ctx: String): Control {
	val id = obj.reqString("id", ctx)
	val kind = obj.reqString("kind", ctx)
	val layer = ControlLayer.fromWire(obj.reqString("layer", ctx))
	val group = obj.reqString("group", ctx)
	val required = obj.reqBoolean("required", ctx)
	val locked = obj.reqBoolean("locked", ctx)
	val scope = Scope.fromWire(obj.reqString("scope", ctx))
	val viewRevision = obj.reqString("viewRevision", ctx)

	return when (kind) {
		"accept-all" -> Control.AcceptAll(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			weight = obj.optString("weight", ctx)?.let(ControlWeight::fromWire),
			grants = decodeControlTargets(obj.reqObject("grants", ctx), "$ctx.grants"),
		)
		"reject-all" -> Control.RejectAll(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			weight = obj.optString("weight", ctx)?.let(ControlWeight::fromWire),
			refuses = decodeControlTargets(obj.reqObject("refuses", ctx), "$ctx.refuses"),
		)
		"settings-link" -> Control.SettingsLink(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			notice = obj.optObject("notice", ctx)?.let { decodeControlNotice(it, "$ctx.notice") },
		)
		"purpose-switch" -> Control.PurposeSwitch(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			purposes = obj.reqStrings("purposes", ctx).map(Purpose::fromWire),
			value = decodeSwitchValue(obj.reqField("value", ctx), "$ctx.value"),
			preselected = obj.optBoolean("preselected", ctx),
		)
		"operation-switch" -> Control.OperationSwitch(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			disabled = obj.reqBoolean("disabled", ctx),
			lockReason = obj.optString("lockReason", ctx)?.let(LockReason::fromWire),
			operation = obj.reqString("operation", ctx),
			parent = obj.reqString("parent", ctx),
			purposes = obj.reqStrings("purposes", ctx).map(Purpose::fromWire),
			requirement = obj.optString("requirement", ctx)?.let(Requirement::fromWire),
			value = decodeSwitchValue(obj.reqField("value", ctx), "$ctx.value"),
			vendor = obj.nullableString("vendor", ctx),
			preselected = obj.optBoolean("preselected", ctx),
		)
		"separate-switch" -> Control.SeparateSwitch(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			activity = Activity.fromWire(obj.reqString("activity", ctx)),
			actor = Actor.fromWire(obj.reqString("actor", ctx)),
			disabled = obj.reqBoolean("disabled", ctx),
			lockReason = obj.optString("lockReason", ctx)?.let(LockReason::fromWire),
			operation = obj.reqString("operation", ctx),
			parent = obj.reqString("parent", ctx),
			purposes = obj.reqStrings("purposes", ctx).map(Purpose::fromWire),
			requirement = Requirement.fromWire(obj.reqString("requirement", ctx)),
			value = decodeSwitchValue(obj.reqField("value", ctx), "$ctx.value"),
		)
		"consent-step" -> Control.ConsentStep(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			actor = Actor.fromWire(obj.reqString("actor", ctx)),
			disabled = obj.reqBoolean("disabled", ctx),
			lockReason = obj.optString("lockReason", ctx)?.let(LockReason::fromWire),
			operation = obj.reqString("operation", ctx),
			parent = obj.reqString("parent", ctx),
			purposes = obj.reqStrings("purposes", ctx).map(Purpose::fromWire),
			requirement = Requirement.fromWire(obj.reqString("requirement", ctx)),
			value = decodeSwitchValue(obj.reqField("value", ctx), "$ctx.value"),
		)
		"objection-switch" -> Control.ObjectionSwitch(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			operation = obj.reqString("operation", ctx),
			value = obj.reqBoolean("value", ctx),
			vendor = obj.nullableString("vendor", ctx),
		)
		"right-link" -> {
			val titlesObj = obj.reqObject("titles", ctx)
			val titles = LinkedHashMap<String, String>(titlesObj.size)
			for ((lang, text) in titlesObj) {
				titles[lang] = text.asReqString("$ctx.titles.$lang")
			}
			Control.RightLink(
				id = id,
				layer = layer,
				group = group,
				required = required,
				locked = locked,
				scope = scope,
				viewRevision = viewRevision,
				alternativeGroup = obj.optString("alternativeGroup", ctx),
				exercised = obj.reqStrings("exercised", ctx),
				icon = obj.optString("icon", ctx)?.let(RightIcon::fromWire),
				rights = obj.reqStrings("rights", ctx),
				titles = titles,
			)
		}
		"notice-at-collection-link" -> Control.NoticeAtCollectionLink(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
		)
		"acknowledge" -> Control.Acknowledge(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
			notice = decodeControlNotice(obj.reqObject("notice", ctx), "$ctx.notice"),
		)
		"close" -> Control.Close(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
		)
		"signal-status" -> Control.SignalStatus(
			id = id,
			layer = layer,
			group = group,
			required = required,
			locked = locked,
			scope = scope,
			viewRevision = viewRevision,
		)
		else -> throw PolicyDecodeException("$ctx: unknown control kind '$kind'")
	}
}

private fun encodeEnvelopeBody(env: Envelope): JsonObject =
	buildJsonObject {
		put("blocking", env.blocking)
		put("container", encodeContainer(env.container))
		put("controls", JsonArray(env.controls.map(::encodeControl)))
		put("edgeStyle", env.edgeStyle.wire)
		put("engine", env.engine)
		put("equalProminence", env.equalProminence)
		put("firstLayer", env.firstLayer.wire)
		put(
			"languages",
			buildJsonObject {
				put("default", env.languages.default?.let(::JsonPrimitive) ?: JsonNull)
				put("offer", JsonArray(env.languages.offer.map(::JsonPrimitive)))
			},
		)
		put("notices", JsonArray(env.notices.map(::JsonPrimitive)))
		put("onClose", env.onClose.wire)
		put("onContinue", env.onContinue.wire)
		put("rejectOnFirstLayer", env.rejectOnFirstLayer)
	}

internal fun encodeEnvelope(env: Envelope): JsonObject =
	buildJsonObject {
		for ((k, v) in encodeEnvelopeBody(env)) {
			put(k, v)
		}
		put("hash", env.hash)
	}

internal fun decodeEnvelope(obj: JsonObject): Envelope {
	val ctx = "envelope"
	val langObj = obj.reqObject("languages", ctx)
	return Envelope(
		engine = obj.reqString("engine", ctx),
		firstLayer = FirstLayer.fromWire(obj.reqString("firstLayer", ctx)),
		container = decodeContainer(obj.reqObject("container", ctx), "$ctx.container"),
		edgeStyle = EdgeStyle.fromWire(obj.reqString("edgeStyle", ctx)),
		blocking = obj.reqBoolean("blocking", ctx),
		rejectOnFirstLayer = obj.reqBoolean("rejectOnFirstLayer", ctx),
		equalProminence = obj.reqBoolean("equalProminence", ctx),
		onClose = DismissAction.fromWire(obj.reqString("onClose", ctx)),
		onContinue = DismissAction.fromWire(obj.reqString("onContinue", ctx)),
		controls = obj.reqArray("controls", ctx).mapIndexed { i, el ->
			decodeControl(el.asReqObject("$ctx.controls[$i]"), "$ctx.controls[$i]")
		},
		languages = EnvelopeLanguages(
			default = langObj.nullableString("default", "$ctx.languages"),
			offer = langObj.reqStrings("offer", "$ctx.languages"),
		),
		notices = obj.reqStrings("notices", ctx),
		hash = obj.reqString("hash", ctx),
	)
}
