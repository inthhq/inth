package com.inth.core.session

import com.inth.core.policies.Act
import com.inth.core.policies.Action
import com.inth.core.policies.CommandTarget
import com.inth.core.policies.Observed
import com.inth.core.policies.Purpose
import com.inth.core.policies.SignalKind
import com.inth.core.policies.Verification

private const val PURPOSE_PREFIX = "purpose:"
private const val OPERATION_PREFIX = "operation:"
private const val RIGHT_PREFIX = "right:"

/** Maps an act's action, target, and control to its schema-3 [V3CommandKind]. */
internal fun commandKind(
	action: Action,
	target: String,
	control: String? = null,
): V3CommandKind =
	when (action) {
		Action.ACKNOWLEDGE -> V3CommandKind.NOTICE_ACKNOWLEDGED
		Action.DISMISS -> V3CommandKind.PROMPT_DISMISSED
		Action.OPT_OUT, Action.LIMIT -> V3CommandKind.OPT_OUT_RECORDED
		Action.SIGNAL -> V3CommandKind.SIGNAL_APPLIED
		Action.OPT_BACK_IN ->
			if (target.startsWith(RIGHT_PREFIX)) V3CommandKind.OPT_OUT_OPTED_BACK_IN
			else V3CommandKind.CONSENT_SAVED
		Action.REFUSE ->
			if (target == "prompt" && (control == "close" || control == "continue")) {
				V3CommandKind.PROMPT_DISMISSED
			} else {
				V3CommandKind.CONSENT_SAVED
			}
		else -> V3CommandKind.CONSENT_SAVED
	}

/** `purpose:<p>` or `operation:<key>` for one operation key. */
internal fun operationTarget(key: String): String =
	if (key.startsWith(PURPOSE_PREFIX)) key else "$OPERATION_PREFIX$key"

/** The command's target: one purpose/operation when every decision names it, else `prompt`. */
internal fun decisionsTarget(decisions: List<V3Decision>): String {
	val ops = LinkedHashSet<String>()
	for (d in decisions) ops.add(d.operation)
	return if (ops.size == 1) operationTarget(ops.first()) else "prompt"
}

/** The operation key a `purpose:` or `operation:` target names, else null. */
internal fun targetKey(target: String): String? =
	when {
		target.startsWith(OPERATION_PREFIX) -> target.removePrefix(OPERATION_PREFIX)
		target.startsWith(PURPOSE_PREFIX) -> target
		else -> null
	}

internal data class ActCapture(
	val observed: Observed,
	val observedSignals: List<SignalKind>,
	val noticeId: String? = null,
)

private fun decisionTargets(decisions: List<V3Decision>): List<CommandTarget> {
	val purposes = ArrayList<Purpose>()
	val operations = ArrayList<String>()
	val separate = ArrayList<CommandTarget>()
	for (d in decisions) {
		when {
			d.activity != null -> separate.add(
				CommandTarget.Separate(
					operation = d.operation,
					purpose = d.purpose,
					activity = d.activity,
				),
			)
			d.operation.startsWith(PURPOSE_PREFIX) ->
				purposes.add(Purpose.fromWire(d.operation.removePrefix(PURPOSE_PREFIX)))
			else -> operations.add(d.operation)
		}
	}
	val out = ArrayList<CommandTarget>()
	if (purposes.isNotEmpty()) out.add(CommandTarget.Purposes(purposes))
	if (operations.isNotEmpty()) out.add(CommandTarget.Operations(operations))
	out.addAll(separate)
	return out
}

private fun plainTarget(command: V3WireCommand, capture: ActCapture): List<CommandTarget> {
	val target = command.target
	if (command.action == Action.SIGNAL) {
		return listOf(CommandTarget.Signal(signal = SignalKind.GPC, bindings = command.bindings.orEmpty()))
	}
	if (target.startsWith(RIGHT_PREFIX)) {
		return listOf(CommandTarget.Right(target.removePrefix(RIGHT_PREFIX)))
	}
	if (target.startsWith("notice:")) {
		val version = command.notice ?: return listOf(CommandTarget.Prompt)
		return listOf(CommandTarget.Notice(notice = capture.noticeId ?: version, version = version))
	}
	if (target.startsWith(PURPOSE_PREFIX)) {
		return listOf(CommandTarget.Purposes(listOf(Purpose.fromWire(target.removePrefix(PURPOSE_PREFIX)))))
	}
	if (target.startsWith(OPERATION_PREFIX)) {
		return listOf(CommandTarget.Operations(listOf(target.removePrefix(OPERATION_PREFIX))))
	}
	return listOf(CommandTarget.Prompt)
}

/**
 * Expands one [V3WireCommand] into the engine [Act]s the client mirror applies in order.
 * Chained parts use `pending:<requestId>` and carry `adapters` only on the last part.
 */
internal fun localActs(
	command: V3WireCommand,
	capture: ActCapture,
	expected: String,
): List<Act> {
	val decisions = command.decisions.orEmpty()
	val targets = if (decisions.isNotEmpty()) decisionTargets(decisions) else plainTarget(command, capture)
	return targets.mapIndexed { index, target ->
		Act(
			requestId = command.requestId,
			idempotencyKey = if (targets.size == 1) command.idempotencyKey else "${command.idempotencyKey}#$index",
			action = command.action,
			target = target,
			scope = command.scope,
			expectedRevision = if (index == 0) expected else "pending:${command.requestId}",
			observed = capture.observed,
			actor = command.actor,
			verification = Verification.VERIFIED,
			source = command.source,
			step = command.step,
			occurredAt = command.occurredAt,
			observedSignals = capture.observedSignals,
			adapters = if (index == targets.lastIndex && !command.adapters.isNullOrEmpty()) command.adapters else null,
		)
	}
}
