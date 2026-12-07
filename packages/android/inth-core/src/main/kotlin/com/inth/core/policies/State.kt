package com.inth.core.policies

import kotlinx.serialization.json.JsonObject

/** Command actions accepted by [applyCommand]. */
public enum class Action(public val wire: String) {
	GRANT("grant"),
	REFUSE("refuse"),
	WITHDRAW("withdraw"),
	OBJECT("object"),
	OPT_OUT("opt-out"),
	LIMIT("limit"),
	OPT_BACK_IN("opt-back-in"),
	ACKNOWLEDGE("acknowledge"),
	DISMISS("dismiss"),
	SIGNAL("signal"),
	RESPOND("respond");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Action =
			byWire[value] ?: throw PolicyDecodeException("Unknown action: $value")
	}
}

/** One `(activity, right)` pair bound to a GPC signal. */
public data class SignalTargetBinding(
	val activity: Activity,
	val right: String,
)

/** Target of a command act. */
public sealed class CommandTarget {
	/** One or more operation keys. */
	public data class Operations(val operations: List<String>) : CommandTarget()

	/** One or more purposes. */
	public data class Purposes(val purposes: List<Purpose>) : CommandTarget()

	/** One separate grant or refusal naming operation, purpose, and activity. */
	public data class Separate(
		val operation: String,
		val purpose: Purpose,
		val activity: Activity,
	) : CommandTarget()

	/** One privacy right by qualified ID. */
	public data class Right(val right: String) : CommandTarget()

	/** One notice version being acknowledged. */
	public data class Notice(val notice: String, val version: String) : CommandTarget()

	/** Prompt-level dismissal or response. */
	public data object Prompt : CommandTarget()

	/** One or more GPC signal bindings. */
	public data class Signal(
		val signal: SignalKind = SignalKind.GPC,
		val bindings: List<SignalTargetBinding>,
	) : CommandTarget()
}

/** Kind of actor issuing an act. */
public enum class ActorType(public val wire: String) {
	SUBJECT("subject"),
	GUARDIAN("guardian"),
	AGENT("agent"),
	BUSINESS("business"),
	OPERATOR("operator"),
	SYSTEM("system");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): ActorType =
			byWire[value] ?: throw PolicyDecodeException("Unknown actor type: $value")
	}
}

/** Who prepared an act on behalf of another actor. */
public enum class PreparedBy(public val wire: String) {
	AGENT("agent");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): PreparedBy =
			byWire[value] ?: throw PolicyDecodeException("Unknown preparedBy: $value")
	}
}

/** Who confirmed an agent-issued act. */
public enum class ConfirmedBy(public val wire: String) {
	SUBJECT("subject"),
	GUARDIAN("guardian");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): ConfirmedBy =
			byWire[value] ?: throw PolicyDecodeException("Unknown confirmedBy: $value")
	}
}

/** Authentication/authorization proof carried on an act. */
public enum class AuthorizationKind(public val wire: String) {
	SIGNED_PERMISSION("signed-permission"),
	GUARDIAN("guardian"),
	ACCOUNT("account");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): AuthorizationKind =
			byWire[value] ?: throw PolicyDecodeException("Unknown authorization kind: $value")
	}
}

/** Authenticated authority attached to an actor. */
public data class Authorization(
	val kind: AuthorizationKind,
	val ref: String,
)

/** Actor metadata carried on an [Act]. */
public data class ActorInfo(
	val type: ActorType,
	val preparedBy: PreparedBy? = null,
	val confirmedBy: ConfirmedBy? = null,
	val authorization: Authorization? = null,
)

/** Verification status of an act. */
public enum class Verification(public val wire: String) {
	VERIFIED("verified"),
	MISMATCH("mismatch"),
	LEGACY("legacy"),
	UNVERIFIABLE("unverifiable");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): Verification =
			byWire[value] ?: throw PolicyDecodeException("Unknown verification: $value")
	}
}

/** Surface or channel that produced an act. */
public enum class ActSource(public val wire: String) {
	BANNER("banner"),
	DIALOG("dialog"),
	WIDGET("widget"),
	CUSTOM_UI("custom-ui"),
	AGENT_TOOL("agent-tool"),
	API("api"),
	MIGRATION("migration"),
	SIGNAL("signal");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): ActSource =
			byWire[value] ?: throw PolicyDecodeException("Unknown act source: $value")
	}
}

/** Revision strings per scope (`device` and `known-person`). */
public data class ScopeRevisions(
	val device: String = ROOT_REVISION,
	val knownPerson: String = ROOT_REVISION,
) {
	public operator fun get(scope: Scope): String =
		when (scope) {
			Scope.DEVICE -> device
			Scope.KNOWN_PERSON -> knownPerson
		}

	internal fun with(scope: Scope, revision: String): ScopeRevisions =
		when (scope) {
			Scope.DEVICE -> copy(device = revision)
			Scope.KNOWN_PERSON -> copy(knownPerson = revision)
		}
}

/**
 * Snapshot of the server-confirmed revisions and pending restrictive request IDs
 * observed by the view that produced an [Act].
 */
public data class Observed(
	val revisions: ScopeRevisions,
	val pending: List<String>,
)

/** One adapter record (such as an encoded TC or AC string) carried on an [Act]. */
public data class ActAdapterRecord(
	val kind: AdapterKind,
	val version: String,
	val nativeInput: String?,
	val output: String,
)

/** Latest stored adapter record for one scope and adapter kind in [SessionState]. */
public data class StoredAdapterRecord(
	val version: String,
	val nativeInput: String?,
	val output: String,
	val requestId: String,
	val seq: Int,
)

/** One recorded consent command act passed to [applyCommand]. */
public data class Act(
	val requestId: String,
	val idempotencyKey: String? = null,
	val action: Action,
	val target: CommandTarget,
	val scope: Scope,
	val expectedRevision: String,
	val observed: Observed,
	val actor: ActorInfo,
	val verification: Verification,
	val source: ActSource? = null,
	val step: Int? = null,
	val occurredAt: String,
	val observedSignals: List<SignalKind>? = null,
	val adapters: List<ActAdapterRecord>? = null,
) {
	public companion object {
		/** Decodes an [Act] from a JSON string. */
		public fun decode(json: String): Act = decodeAct(parseJsonObject(json, "Act"))

		/** Decodes an [Act] from a parsed [JsonObject]. */
		public fun decode(json: JsonObject): Act = decodeAct(json)
	}
}

/** Actor category recorded on an effective [Grant]. */
public enum class GrantBy(public val wire: String) {
	SUBJECT("subject"),
	GUARDIAN("guardian"),
	AGENT("agent");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): GrantBy =
			byWire[value] ?: throw PolicyDecodeException("Unknown grantBy: $value")
	}
}

/** Kind of right restriction recorded in [SessionState.rights]. */
public enum class RightRestrictionKind(public val wire: String) {
	OPT_OUT("opt-out"),
	LIMIT("limit");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): RightRestrictionKind =
			byWire[value] ?: throw PolicyDecodeException("Unknown right restriction kind: $value")
	}
}

/** Reason an act was refused or fell back to device scope. */
public enum class IneffectiveReason(public val wire: String) {
	DUPLICATE("duplicate"),
	UNVERIFIED("unverified"),
	ACTOR_INELIGIBLE("actor-ineligible"),
	NEEDS_PERSON("needs-person"),
	NEEDS_GUARDIAN("needs-guardian"),
	NEEDS_AUTHORITY("needs-authority"),
	REVISION_CONFLICT("revision-conflict"),
	ALREADY_ACTIVE("already-active"),
	STEP_MISMATCH("step-mismatch"),
	STEP_EXPIRED("step-expired"),
	NOTHING_TO_OPT_BACK_IN("nothing-to-opt-back-in"),
	NEEDS_SIGNED_PERMISSION("needs-signed-permission");

	internal companion object {
		private val byWire = entries.associateBy { it.wire }

		fun fromWire(value: String): IneffectiveReason =
			byWire[value] ?: throw PolicyDecodeException("Unknown ineffective reason: $value")
	}
}

/** One active grant stored in [SessionState]. */
public data class Grant(
	val target: String,
	val purpose: Purpose? = null,
	val activity: Activity? = null,
	val by: GrantBy,
	val scope: Scope,
	val at: String,
	val seq: Int,
	val requestId: String,
	val legacy: Boolean? = null,
)

/** One refusal or withdrawal stored in [SessionState]. */
public data class Refusal(
	val target: String,
	val purpose: Purpose? = null,
	val activity: Activity? = null,
	val scope: Scope,
	val at: String,
	val seq: Int,
	val requestId: String,
	val migrated: Boolean? = null,
)

/** One exercised privacy right stored in [SessionState]. */
public data class RightRestriction(
	val kind: RightRestrictionKind,
	val right: String,
	val scope: Scope,
	val at: String,
	val seq: Int,
	val requestId: String,
)

/** One objection stored in [SessionState]. */
public data class Objection(
	val operation: String,
	val scope: Scope,
	val at: String,
	val seq: Int,
	val requestId: String,
)

/** One GPC signal restriction (active or lifted) stored in [SessionState]. */
public data class SignalRestriction(
	val signal: SignalKind = SignalKind.GPC,
	val activity: Activity,
	val right: String,
	val scope: Scope,
	val firstSeenAt: String,
	val seq: Int,
	val requestId: String,
	val optedBackInAt: String? = null,
	val optedBackInRevision: String? = null,
	val absentAfterOptBackIn: Boolean? = null,
)

/** Resolved per-scope observed sequence numbers stored on a [PendingOptBackIn]. */
public data class ScopeObservedSeq(
	val device: Int?,
	val knownPerson: Int?,
) {
	public operator fun get(scope: Scope): Int? =
		when (scope) {
			Scope.DEVICE -> device
			Scope.KNOWN_PERSON -> knownPerson
		}
}

/** Step 1 of an in-progress two-step lift stored in [SessionState]. */
public data class PendingOptBackIn(
	val right: String,
	val scope: Scope,
	val requestId: String,
	val at: String,
	val resultingRevision: String,
	val expectedSeq: Int?,
	val observedSeq: ScopeObservedSeq,
	val observedPending: List<String>,
	val actor: ActorType,
	val authority: String?,
)

/** Last applied act reference for one scope. */
public data class LastAppliedEntry(
	val requestId: String,
	val revision: String,
)

/** Last applied act per scope (`device` and `known-person`). */
public data class ScopeLastApplied(
	val device: LastAppliedEntry? = null,
	val knownPerson: LastAppliedEntry? = null,
) {
	public operator fun get(scope: Scope): LastAppliedEntry? =
		when (scope) {
			Scope.DEVICE -> device
			Scope.KNOWN_PERSON -> knownPerson
		}

	internal fun with(scope: Scope, entry: LastAppliedEntry?): ScopeLastApplied =
		when (scope) {
			Scope.DEVICE -> copy(device = entry)
			Scope.KNOWN_PERSON -> copy(knownPerson = entry)
		}
}

/** Cleared restrictions retained for covering-restriction revision checks. */
public data class ClearedRestrictions(
	val refusals: List<Refusal> = emptyList(),
	val objections: List<Objection> = emptyList(),
	val rights: List<RightRestriction> = emptyList(),
)

/** One recorded notice acknowledgement. */
public data class Acknowledgement(
	val notice: String,
	val version: String,
	val scope: Scope,
	val at: String,
)

/** Latest stored adapter records per scope (`device` and `known-person`). */
public data class ScopeAdapters(
	val device: Map<AdapterKind, StoredAdapterRecord> = emptyMap(),
	val knownPerson: Map<AdapterKind, StoredAdapterRecord> = emptyMap(),
) {
	public operator fun get(scope: Scope): Map<AdapterKind, StoredAdapterRecord> =
		when (scope) {
			Scope.DEVICE -> device
			Scope.KNOWN_PERSON -> knownPerson
		}

	internal fun with(scope: Scope, records: Map<AdapterKind, StoredAdapterRecord>): ScopeAdapters =
		when (scope) {
			Scope.DEVICE -> copy(device = records)
			Scope.KNOWN_PERSON -> copy(knownPerson = records)
		}
}

/** One entry in [SessionState.log]. */
public data class LogEntry(
	val requestId: String,
	val action: Action,
	val effective: Boolean,
	val reason: IneffectiveReason? = null,
	val resultingRevision: String,
)

/**
 * Visitor consent session state produced by [applyCommand] and read by [gate] and [envelope].
 *
 * Decode from wire JSON with [SessionState.decode] or start from an empty state with
 * [SessionState.initial].
 */
public data class SessionState(
	val seq: Int,
	val revisions: ScopeRevisions,
	val lastApplied: ScopeLastApplied,
	val seen: List<String>,
	val grants: List<Grant>,
	val refusals: List<Refusal>,
	val rights: List<RightRestriction>,
	val objections: List<Objection>,
	val signals: List<SignalRestriction>,
	val pendingOptBackIns: List<PendingOptBackIn>,
	val cleared: ClearedRestrictions,
	val acknowledgements: List<Acknowledgement>,
	val adapters: ScopeAdapters,
	val log: List<LogEntry>,
) {
	/** Encodes this session state into canonical JSON form. */
	internal fun toJsonElement(): JsonObject = encodeSessionState(this)

	public companion object {
		/** Empty initial session state at revision `root`. */
		public fun initial(): SessionState =
			SessionState(
				seq = 0,
				revisions = ScopeRevisions(device = ROOT_REVISION, knownPerson = ROOT_REVISION),
				lastApplied = ScopeLastApplied(device = null, knownPerson = null),
				seen = emptyList(),
				grants = emptyList(),
				refusals = emptyList(),
				rights = emptyList(),
				objections = emptyList(),
				signals = emptyList(),
				pendingOptBackIns = emptyList(),
				cleared = ClearedRestrictions(),
				acknowledgements = emptyList(),
				adapters = ScopeAdapters(),
				log = emptyList(),
			)

		/** Decodes a [SessionState] from a JSON string. */
		public fun decode(json: String): SessionState = decodeSessionState(parseJsonObject(json, "SessionState"))

		/** Decodes a [SessionState] from a parsed [JsonObject]. */
		public fun decode(json: JsonObject): SessionState = decodeSessionState(json)
	}
}

/** Receipt-time signal observation carried in [TransitionContext]. */
public data class Receipt(val gpc: Boolean)

/** Policy and receipt context passed to [applyCommand]. */
public data class TransitionContext(
	val policy: ResolvedPolicy,
	val receipt: Receipt? = null,
	val recordedAt: String? = null,
)

/** Result of applying one [Act] to a [SessionState] via [applyCommand]. */
public data class Transition(
	val state: SessionState,
	val effective: Boolean,
	val reason: IneffectiveReason? = null,
	val receiptBindings: List<SignalTargetBinding>? = null,
)

private const val TWO_STEP_WINDOW = "PT15M"

private enum class ActionClass {
	RESTRICTIVE,
	EXPANDING,
	NEUTRAL,
}

private fun classifyAction(action: Action): ActionClass =
	when (action) {
		Action.GRANT, Action.OPT_BACK_IN -> ActionClass.EXPANDING
		Action.REFUSE, Action.WITHDRAW, Action.OBJECT, Action.OPT_OUT, Action.LIMIT, Action.SIGNAL ->
			ActionClass.RESTRICTIVE
		Action.ACKNOWLEDGE, Action.DISMISS, Action.RESPOND -> ActionClass.NEUTRAL
	}

private fun revisionSeq(revision: String): Int? {
	if (revision == ROOT_REVISION) return 0
	if (revision.length < 2 || revision[0] != 'r') return null
	for (i in 1 until revision.length) {
		if (revision[i] !in '0'..'9') return null
	}
	return revision.substring(1).toIntOrNull()
}

private fun expectedSeq(state: SessionState, act: Act): Int? {
	if (act.expectedRevision.startsWith("pending:")) {
		val requestId = act.expectedRevision.removePrefix("pending:")
		val last = state.lastApplied[act.scope]
		return if (last?.requestId == requestId) revisionSeq(last.revision) else null
	}
	return revisionSeq(act.expectedRevision)
}

private fun observedSeq(observed: Observed): ScopeObservedSeq =
	ScopeObservedSeq(
		device = revisionSeq(observed.revisions.device),
		knownPerson = revisionSeq(observed.revisions.knownPerson),
	)

private class Entities(
	val operations: Set<String>,
	val purposes: Set<Purpose>,
)

private fun entities(
	policy: ResolvedPolicy,
	operations: List<String>,
	purposes: List<Purpose>,
): Entities {
	val ops = HashSet<String>(operations)
	val purps = HashSet<Purpose>(purposes)
	if (purps.isNotEmpty()) {
		for (op in policy.operations) {
			if (op.purposes.any { it in purps }) {
				ops.add(op.key)
			}
		}
		for (q in purps) {
			ops.add(syntheticKey(q))
		}
	}
	return Entities(ops, purps)
}

private fun keyEntities(policy: ResolvedPolicy, key: String): Entities {
	if (isSyntheticKey(key)) {
		val purpose = Purpose.fromWireOrNull(key.removePrefix("purpose:"))
		if (purpose != null) {
			return entities(policy, emptyList(), listOf(purpose))
		}
	}
	return entities(policy, listOf(key), emptyList())
}

private fun overlap(a: Entities, b: Entities): Boolean =
	a.operations.any { it in b.operations } || a.purposes.any { it in b.purposes }

internal fun restrictionCovers(
	policy: ResolvedPolicy,
	restricted: String,
	expanding: String,
): Boolean = overlap(keyEntities(policy, expanding), keyEntities(policy, restricted))

private fun targetEntities(policy: ResolvedPolicy, target: CommandTarget): Entities =
	when (target) {
		is CommandTarget.Operations -> entities(policy, target.operations, emptyList())
		is CommandTarget.Purposes -> entities(policy, emptyList(), target.purposes)
		is CommandTarget.Separate -> entities(policy, listOf(target.operation), emptyList())
		else -> Entities(emptySet(), emptySet())
	}

private fun rightTargets(
	policy: ResolvedPolicy,
	right: String,
	activity: Activity? = null,
): Entities {
	val targets = policy.index.rightsById[right]?.targets.orEmpty()
		.filter { activity == null || it.activity == activity }
	return entities(policy, targets.map { it.operation }, emptyList())
}

internal data class Restriction(
	val id: String,
	val requestId: String,
	val scope: Scope,
	val seq: Int,
	val at: String,
)

private fun signalRestriction(s: SignalRestriction): Restriction =
	Restriction(
		id = "signal:${s.activity.wire}|${s.right}|${s.scope.wire}|${s.firstSeenAt}",
		requestId = s.requestId,
		scope = s.scope,
		seq = s.seq,
		at = s.firstSeenAt,
	)

private fun recorded(r: Refusal): Restriction = Restriction(r.requestId, r.requestId, r.scope, r.seq, r.at)
private fun recorded(o: Objection): Restriction = Restriction(o.requestId, o.requestId, o.scope, o.seq, o.at)
private fun recorded(r: RightRestriction): Restriction = Restriction(r.requestId, r.requestId, r.scope, r.seq, r.at)

internal fun coveringRestrictions(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
): List<Restriction> {
	val target = act.target
	val refusals = state.refusals + state.cleared.refusals
	val objections = state.objections + state.cleared.objections
	val rights = state.rights + state.cleared.rights
	if (target is CommandTarget.Right) {
		val out = ArrayList<Restriction>()
		for (r in rights) {
			if (r.right == target.right && r.scope == act.scope) out.add(recorded(r))
		}
		for (s in state.signals) {
			if (s.right == target.right && s.scope == act.scope) out.add(signalRestriction(s))
		}
		return out
	}
	val mine = targetEntities(policy, target)
	val objected = objections
		.filter { o -> overlap(mine, keyEntities(policy, o.operation)) }
		.map(::recorded)
	if (act.action == Action.OPT_BACK_IN) {
		return objected
	}
	val out = ArrayList<Restriction>()
	for (r in refusals) {
		val covers =
			if (r.activity == null) {
				overlap(mine, keyEntities(policy, r.target))
			} else {
				target is CommandTarget.Separate &&
					target.operation == r.target &&
					target.purpose == r.purpose &&
					target.activity == r.activity
			}
		if (covers) out.add(recorded(r))
	}
	out.addAll(objected)
	for (r in rights) {
		if (overlap(mine, rightTargets(policy, r.right))) out.add(recorded(r))
	}
	for (s in state.signals) {
		if (overlap(mine, rightTargets(policy, s.right, s.activity))) out.add(signalRestriction(s))
	}
	return out
}

private fun actKey(act: Act): String = act.idempotencyKey ?: "${act.requestId}#${act.step ?: 0}"

private fun scopeDecisionChanged(before: SessionState, after: SessionState, scope: Scope): Boolean =
	before.grants.filter { it.scope == scope } != after.grants.filter { it.scope == scope } ||
		before.refusals.filter { it.scope == scope } != after.refusals.filter { it.scope == scope } ||
		before.objections.filter { it.scope == scope } != after.objections.filter { it.scope == scope } ||
		before.rights.filter { it.scope == scope } != after.rights.filter { it.scope == scope } ||
		before.signals.filter { it.scope == scope } != after.signals.filter { it.scope == scope }

private fun earlierPartRefused(state: SessionState, act: Act): Boolean =
	state.log.any { entry ->
		entry.requestId == act.requestId && !entry.effective && entry.reason != IneffectiveReason.DUPLICATE
	}

private fun nextScopeAdapters(
	current: Map<AdapterKind, StoredAdapterRecord>,
	act: Act,
	appliedScope: Scope,
	seq: Int,
	changed: Boolean,
	wholeCommand: Boolean,
): Map<AdapterKind, StoredAdapterRecord> {
	val carried = if (appliedScope == act.scope && wholeCommand) act.adapters.orEmpty() else emptyList()
	if (!changed && carried.isEmpty()) {
		return current
	}
	val next = if (changed) LinkedHashMap<AdapterKind, StoredAdapterRecord>() else LinkedHashMap(current)
	for (record in carried) {
		next[record.kind] = StoredAdapterRecord(
			version = record.version,
			nativeInput = record.nativeInput,
			output = record.output,
			requestId = act.requestId,
			seq = seq,
		)
	}
	return next
}

private fun commit(
	state: SessionState,
	act: Act,
	candidate: SessionState,
	scope: Scope,
): Transition {
	val seq = state.seq + 1
	val revision = "r$seq"
	val changed = scopeDecisionChanged(state, candidate, scope)
	val currentAdapters = state.adapters[scope]
	val scopeAdapters = nextScopeAdapters(
		current = currentAdapters,
		act = act,
		appliedScope = scope,
		seq = seq,
		changed = changed,
		wholeCommand = !earlierPartRefused(state, act),
	)
	val adapters =
		if (scopeAdapters === currentAdapters) {
			state.adapters
		} else {
			state.adapters.with(scope, scopeAdapters)
		}
	return Transition(
		effective = true,
		state = candidate.copy(
			adapters = adapters,
			lastApplied = state.lastApplied.with(scope, LastAppliedEntry(requestId = act.requestId, revision = revision)),
			log = state.log + LogEntry(
				requestId = act.requestId,
				action = act.action,
				effective = true,
				reason = null,
				resultingRevision = revision,
			),
			revisions = state.revisions.with(scope, revision),
			seen = state.seen + actKey(act),
			seq = seq,
		),
	)
}

private fun reject(state: SessionState, act: Act, reason: IneffectiveReason): Transition =
	Transition(
		effective = false,
		reason = reason,
		state = state.copy(
			log = state.log + LogEntry(
				requestId = act.requestId,
				action = act.action,
				effective = false,
				reason = reason,
				resultingRevision = state.revisions[act.scope],
			),
			seen = if (reason == IneffectiveReason.DUPLICATE) state.seen else state.seen + actKey(act),
		),
	)

private fun hasAccountAuthority(act: Act): Boolean {
	val auth = act.actor.authorization ?: return false
	return act.actor.type != ActorType.GUARDIAN || auth.kind == AuthorizationKind.GUARDIAN
}

private fun effectiveScope(act: Act): Scope =
	if (act.scope == Scope.KNOWN_PERSON && !hasAccountAuthority(act)) Scope.DEVICE else act.scope

private fun lacksSignedPermission(act: Act, policy: ResolvedPolicy): Boolean {
	val target = act.target
	if (act.actor.type != ActorType.AGENT ||
		!policy.agentOptOutRequiresSignedPermission ||
		target !is CommandTarget.Right ||
		act.actor.authorization?.kind == AuthorizationKind.SIGNED_PERMISSION
	) {
		return false
	}
	return policy.index.rightsById[target.right]?.agentPermissionMayBeRequired == true
}

private sealed class GrantorResult {
	data class Eligible(val by: GrantBy) : GrantorResult()
	data class Ineffective(val reason: IneffectiveReason) : GrantorResult()
}

private fun grantor(act: Act, settings: ResolvedSettings): GrantorResult {
	val actor = act.actor
	if (act.scope == Scope.KNOWN_PERSON && actor.authorization == null) {
		return GrantorResult.Ineffective(IneffectiveReason.NEEDS_AUTHORITY)
	}
	return when (actor.type) {
		ActorType.SUBJECT -> GrantorResult.Eligible(GrantBy.SUBJECT)
		ActorType.GUARDIAN ->
			if (actor.authorization?.kind == AuthorizationKind.GUARDIAN) {
				GrantorResult.Eligible(GrantBy.GUARDIAN)
			} else {
				GrantorResult.Ineffective(IneffectiveReason.NEEDS_GUARDIAN)
			}
		ActorType.AGENT -> {
			if (actor.confirmedBy == ConfirmedBy.GUARDIAN && actor.authorization?.kind != AuthorizationKind.GUARDIAN) {
				GrantorResult.Ineffective(IneffectiveReason.NEEDS_GUARDIAN)
			} else if (settings.agentsGrant == AgentsGrantMode.ALLOWED || actor.confirmedBy != null) {
				GrantorResult.Eligible(GrantBy.AGENT)
			} else {
				GrantorResult.Ineffective(IneffectiveReason.NEEDS_PERSON)
			}
		}
		ActorType.BUSINESS, ActorType.OPERATOR, ActorType.SYSTEM ->
			GrantorResult.Ineffective(IneffectiveReason.ACTOR_INELIGIBLE)
	}
}

private fun builtAtSeq(state: SessionState, act: Act): Int? {
	if (act.expectedRevision.startsWith("pending:")) {
		val requestId = act.expectedRevision.removePrefix("pending:")
		for (i in state.log.lastIndex downTo 0) {
			val entry = state.log[i]
			if (entry.requestId == requestId && entry.effective) {
				return revisionSeq(entry.resultingRevision)
			}
		}
		return null
	}
	return revisionSeq(act.expectedRevision)
}

private class AbsenceResult(
	val state: SessionState,
	val cleared: List<SignalRestriction>,
)

private fun markAbsence(state: SessionState, act: Act): AbsenceResult {
	val observedSignals = act.observedSignals
	if (observedSignals == null || SignalKind.GPC in observedSignals) {
		return AbsenceResult(state, emptyList())
	}
	val built = builtAtSeq(state, act)
	val cleared = ArrayList<SignalRestriction>()
	val signals = state.signals.map { s ->
		if (s.optedBackInAt == null || s.absentAfterOptBackIn == true) {
			s
		} else {
			val seen = if (act.scope == s.scope) built else revisionSeq(act.observed.revisions[s.scope])
			val lifted = revisionSeq(s.optedBackInRevision ?: ROOT_REVISION)
			if (seen == null || lifted == null || seen < lifted) {
				s
			} else {
				val next = s.copy(absentAfterOptBackIn = true)
				cleared.add(next)
				next
			}
		}
	}
	return if (cleared.isEmpty()) {
		AbsenceResult(state, cleared)
	} else {
		AbsenceResult(state.copy(signals = signals), cleared)
	}
}

private fun objectionKeys(target: CommandTarget): List<String> =
	when (target) {
		is CommandTarget.Operations -> target.operations
		is CommandTarget.Purposes -> target.purposes.map(::syntheticKey)
		else -> emptyList()
	}

private fun rightAppliedScope(act: Act, policy: ResolvedPolicy): Scope {
	val scope = effectiveScope(act)
	return if (scope == Scope.KNOWN_PERSON && lacksSignedPermission(act, policy)) Scope.DEVICE else scope
}

private fun restrictRight(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
	right: String,
	pendingOptBackIns: List<PendingOptBackIn>,
): Transition {
	val scope = effectiveScope(act)
	val deviceOnly = rightAppliedScope(act, policy) != scope
	val applied = if (deviceOnly) Scope.DEVICE else scope
	val kind = if (act.action == Action.LIMIT) RightRestrictionKind.LIMIT else RightRestrictionKind.OPT_OUT
	val transition = commit(
		state = state,
		act = act,
		candidate = state.copy(
			pendingOptBackIns = pendingOptBackIns,
			rights = state.rights + RightRestriction(
				kind = kind,
				right = right,
				scope = applied,
				at = act.occurredAt,
				seq = state.seq + 1,
				requestId = act.requestId,
			),
		),
		scope = applied,
	)
	if (!deviceOnly) return transition
	val updatedLog = transition.state.log.toMutableList()
	if (updatedLog.isNotEmpty()) {
		updatedLog[updatedLog.lastIndex] = updatedLog.last().copy(reason = IneffectiveReason.NEEDS_SIGNED_PERMISSION)
	}
	return transition.copy(
		reason = IneffectiveReason.NEEDS_SIGNED_PERMISSION,
		state = transition.state.copy(log = updatedLog),
	)
}

private fun applyRestrictive(state: SessionState, act: Act, policy: ResolvedPolicy): Transition {
	val scope = effectiveScope(act)
	val seq = state.seq + 1
	val target = act.target

	val restricted = HashSet<String>()
	var restrictedScope = Scope.DEVICE
	when (target) {
		is CommandTarget.Right -> {
			restricted.add(target.right)
			restrictedScope = rightAppliedScope(act, policy)
		}
		is CommandTarget.Signal -> {
			for (b in target.bindings) restricted.add(b.right)
		}
		else -> Unit
	}
	val pendingOptBackIns = state.pendingOptBackIns.filter { p ->
		p.right !in restricted || (p.scope == Scope.KNOWN_PERSON && restrictedScope == Scope.DEVICE)
	}

	if (act.action == Action.OPT_OUT || act.action == Action.LIMIT) {
		return if (target is CommandTarget.Right) {
			restrictRight(state, act, policy, target.right, pendingOptBackIns)
		} else {
			reject(state, act, IneffectiveReason.ACTOR_INELIGIBLE)
		}
	}

	if (act.action == Action.SIGNAL) {
		if (target !is CommandTarget.Signal) {
			return reject(state, act, IneffectiveReason.ACTOR_INELIGIBLE)
		}
		var changed = false
		val signals = state.signals.toMutableList()
		for (binding in target.bindings) {
			val index = signals.indexOfFirst { s -> s.activity == binding.activity && s.right == binding.right }
			val existing = if (index >= 0) signals[index] else null
			if (existing != null && (existing.optedBackInAt == null || existing.absentAfterOptBackIn != true)) {
				continue
			}
			changed = true
			val record = SignalRestriction(
				signal = SignalKind.GPC,
				activity = binding.activity,
				right = binding.right,
				scope = Scope.DEVICE,
				firstSeenAt = act.occurredAt,
				seq = seq,
				requestId = act.requestId,
			)
			if (index < 0) signals.add(record) else signals[index] = record
		}
		return if (changed) {
			commit(state, act, state.copy(pendingOptBackIns = pendingOptBackIns, signals = signals), Scope.DEVICE)
		} else {
			reject(state, act, IneffectiveReason.ALREADY_ACTIVE)
		}
	}

	if (act.action == Action.OBJECT) {
		val keys = objectionKeys(target)
		val added = keys.map { opKey ->
			Objection(operation = opKey, scope = scope, at = act.occurredAt, seq = seq, requestId = act.requestId)
		}
		return commit(state, act, state.copy(objections = state.objections + added), scope)
	}

	// refuse or withdraw
	val migrated: Boolean? = if (act.source == ActSource.MIGRATION) true else null
	return when (target) {
		is CommandTarget.Separate -> commit(
			state = state,
			act = act,
			candidate = state.copy(
				grants = state.grants.filter { g ->
					g.scope != scope || !(g.target == target.operation && g.purpose == target.purpose && g.activity == target.activity)
				},
				refusals = state.refusals + Refusal(
					target = target.operation,
					purpose = target.purpose,
					activity = target.activity,
					scope = scope,
					at = act.occurredAt,
					seq = seq,
					requestId = act.requestId,
				),
			),
			scope = scope,
		)
		is CommandTarget.Operations -> {
			val ops = target.operations.toHashSet()
			commit(
				state = state,
				act = act,
				candidate = state.copy(
					grants = state.grants.filter { g -> g.scope != scope || g.target !in ops },
					refusals = state.refusals + target.operations.map { opKey ->
						Refusal(
							target = opKey,
							scope = scope,
							at = act.occurredAt,
							seq = seq,
							requestId = act.requestId,
							migrated = migrated,
						)
					},
				),
				scope = scope,
			)
		}
		is CommandTarget.Purposes -> {
			val covered = entities(policy, emptyList(), target.purposes)
			commit(
				state = state,
				act = act,
				candidate = state.copy(
					grants = state.grants.filter { g ->
						g.scope != scope || (
							g.target !in covered.operations &&
								!(isSyntheticKey(g.target) && Purpose.fromWireOrNull(g.target.removePrefix("purpose:")) in covered.purposes)
							)
					},
					refusals = state.refusals + target.purposes.map { q ->
						Refusal(
							target = syntheticKey(q),
							scope = scope,
							at = act.occurredAt,
							seq = seq,
							requestId = act.requestId,
						)
					},
				),
				scope = scope,
			)
		}
		else -> commit(state, act, state, scope)
	}
}

private fun authorityOf(act: Act): String? {
	val auth = act.actor.authorization ?: return null
	return "${auth.kind.wire}:${auth.ref}"
}

private fun expectsStepOne(state: SessionState, act: Act, pending: PendingOptBackIn): Boolean {
	val expected = expectedSeq(state, act)
	return expected != null && expected == revisionSeq(pending.resultingRevision)
}

private fun pendingStep(state: SessionState, act: Act): PendingOptBackIn? {
	val target = act.target
	if (act.action != Action.OPT_BACK_IN || act.step != 2 || target !is CommandTarget.Right) {
		return null
	}
	return state.pendingOptBackIns.firstOrNull { p ->
		p.right == target.right &&
			p.scope == act.scope &&
			p.requestId == act.requestId &&
			expectsStepOne(state, act, p)
	}
}

private fun liftRight(
	state: SessionState,
	act: Act,
	right: String,
	policy: ResolvedPolicy,
	receivedAt: String,
): Transition {
	val definition = policy.index.rightsById[right]
	fun apply(s: SessionState): Transition {
		val (liftedRights, keptRights) = s.rights.partition { r -> r.right == right && r.scope == act.scope }
		val cleared = s.cleared.copy(rights = s.cleared.rights + liftedRights)
		val signals = s.signals.map { sig ->
			if (sig.right == right && sig.scope == act.scope && sig.optedBackInAt == null) {
				sig.copy(
					absentAfterOptBackIn = false,
					optedBackInAt = act.occurredAt,
					optedBackInRevision = "r${s.seq + 1}",
				)
			} else {
				sig
			}
		}
		val pendingOptBackIns = s.pendingOptBackIns.filterNot { p -> p.right == right && p.scope == act.scope }
		return commit(
			state = s,
			act = act,
			candidate = s.copy(
				cleared = cleared,
				pendingOptBackIns = pendingOptBackIns,
				rights = keptRights,
				signals = signals,
			),
			scope = act.scope,
		)
	}

	if (definition?.twoStepOptBackIn != true) {
		return if (act.step == 2) reject(state, act, IneffectiveReason.STEP_MISMATCH) else apply(state)
	}
	if (act.step != 2) {
		val pending = PendingOptBackIn(
			right = right,
			scope = act.scope,
			requestId = act.requestId,
			at = receivedAt,
			resultingRevision = "r${state.seq + 1}",
			expectedSeq = expectedSeq(state, act),
			observedSeq = observedSeq(act.observed),
			observedPending = act.observed.pending.toList(),
			actor = act.actor.type,
			authority = authorityOf(act),
		)
		val updatedPending = state.pendingOptBackIns.filterNot { p ->
			p.right == right && p.scope == act.scope && p.requestId == act.requestId
		} + pending
		return commit(state, act, state.copy(pendingOptBackIns = updatedPending), act.scope)
	}

	val pending = state.pendingOptBackIns.firstOrNull { p ->
		p.right == right && p.scope == act.scope && p.requestId == act.requestId
	}
	if (pending == null ||
		pending.actor != act.actor.type ||
		pending.authority != authorityOf(act) ||
		!expectsStepOne(state, act, pending)
	) {
		return reject(state, act, IneffectiveReason.STEP_MISMATCH)
	}
	if (compareInstants(receivedAt, pending.at) < 0 ||
		compareToExact(receivedAt, addExact(pending.at, TWO_STEP_WINDOW)) > 0
	) {
		return reject(state, act, IneffectiveReason.STEP_EXPIRED)
	}
	return apply(state)
}

private fun restrictionCheck(state: SessionState, act: Act, policy: ResolvedPolicy): IneffectiveReason? {
	val pending = pendingStep(state, act)
	val expected = if (pending == null) expectedSeq(state, act) else pending.expectedSeq
	val observed = if (pending == null) observedSeq(act.observed) else pending.observedSeq
	val observedPending = if (pending == null) act.observed.pending else pending.observedPending
	if (expected == null) {
		return IneffectiveReason.REVISION_CONFLICT
	}
	val covering = coveringRestrictions(state, act, policy)
	val conflict = covering.any { r ->
		if (r.seq > expected) {
			true
		} else {
			val seen = observed[r.scope]
			val seenByRevision = seen != null && r.seq <= seen
			val seenByPending = r.requestId in observedPending
			!seenByRevision && !seenByPending
		}
	}
	return if (conflict) IneffectiveReason.REVISION_CONFLICT else null
}

private fun checkExpanding(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
	legacy: Boolean,
): GrantorResult {
	if (legacy) {
		val err = restrictionCheck(state, act, policy)
		return if (err != null) GrantorResult.Ineffective(err) else GrantorResult.Eligible(GrantBy.SUBJECT)
	}
	if (act.verification != Verification.VERIFIED) {
		return GrantorResult.Ineffective(IneffectiveReason.UNVERIFIED)
	}
	val byResult = grantor(act, policy.settings)
	if (byResult is GrantorResult.Ineffective) return byResult
	val err = restrictionCheck(state, act, policy)
	return if (err != null) GrantorResult.Ineffective(err) else byResult
}

private fun liftObjection(state: SessionState, act: Act): Transition {
	val keys = objectionKeys(act.target).toHashSet()
	val (lifted, kept) = state.objections.partition { o -> o.operation in keys && o.scope == act.scope }
	if (lifted.isEmpty()) {
		return reject(state, act, IneffectiveReason.NOTHING_TO_OPT_BACK_IN)
	}
	val cleared = state.cleared.copy(objections = state.cleared.objections + lifted)
	return commit(state, act, state.copy(cleared = cleared, objections = kept), act.scope)
}

private fun grantsFor(
	target: CommandTarget,
	by: GrantBy,
	scope: Scope,
	at: String,
	seq: Int,
	requestId: String,
	legacy: Boolean?,
): List<Grant> =
	when (target) {
		is CommandTarget.Operations -> target.operations.map { opKey ->
			Grant(target = opKey, by = by, scope = scope, at = at, seq = seq, requestId = requestId, legacy = legacy)
		}
		is CommandTarget.Purposes -> target.purposes.map { q ->
			Grant(target = syntheticKey(q), by = by, scope = scope, at = at, seq = seq, requestId = requestId, legacy = legacy)
		}
		is CommandTarget.Separate -> listOf(
			Grant(
				target = target.operation,
				purpose = target.purpose,
				activity = target.activity,
				by = by,
				scope = scope,
				at = at,
				seq = seq,
				requestId = requestId,
				legacy = legacy,
			),
		)
		else -> emptyList()
	}

private fun sameGrant(a: Grant, b: Grant): Boolean =
	a.target == b.target &&
		a.purpose == b.purpose &&
		a.activity == b.activity &&
		a.by == b.by &&
		a.scope == b.scope

private fun applyExpanding(
	state: SessionState,
	act: Act,
	policy: ResolvedPolicy,
	receivedAt: String,
): Transition {
	val legacy = act.action == Action.GRANT &&
		act.verification == Verification.LEGACY &&
		act.source == ActSource.MIGRATION
	val checked = checkExpanding(state, act, policy, legacy)
	if (checked is GrantorResult.Ineffective) {
		return reject(state, act, checked.reason)
	}
	val by = (checked as GrantorResult.Eligible).by
	if (act.action == Action.OPT_BACK_IN) {
		return when (val target = act.target) {
			is CommandTarget.Right -> liftRight(state, act, target.right, policy, receivedAt)
			else -> liftObjection(state, act)
		}
	}
	val added = grantsFor(
		target = act.target,
		by = by,
		scope = act.scope,
		at = act.occurredAt,
		seq = state.seq + 1,
		requestId = act.requestId,
		legacy = if (legacy) true else null,
	)
	val grants = state.grants.filter { g -> added.none { n -> sameGrant(g, n) } } + added
	val (answered, keptRefusals) = state.refusals.partition { r ->
		r.scope == act.scope && added.any { g ->
			g.target == r.target && g.activity == r.activity && g.purpose == r.purpose
		}
	}
	val cleared = state.cleared.copy(refusals = state.cleared.refusals + answered)
	return commit(
		state = state,
		act = act,
		candidate = state.copy(cleared = cleared, grants = grants, refusals = keptRefusals),
		scope = act.scope,
	)
}

private class ReceiptPresenceResult(
	val state: SessionState,
	val bindings: List<SignalTargetBinding>,
)

private fun applyReceiptPresence(
	absence: AbsenceResult,
	act: Act,
	ctx: TransitionContext,
): ReceiptPresenceResult {
	if (ctx.receipt?.gpc != true || absence.cleared.isEmpty()) {
		return ReceiptPresenceResult(absence.state, emptyList())
	}
	val bindings = absence.cleared
		.filter { s -> ctx.policy.signals.any { b -> b.activity == s.activity && b.right == s.right } }
		.map { s -> SignalTargetBinding(activity = s.activity, right = s.right) }
	if (bindings.isEmpty()) {
		return ReceiptPresenceResult(absence.state, emptyList())
	}
	val requestId = "receipt-gpc:${act.requestId}"
	val syntheticAct = Act(
		requestId = requestId,
		idempotencyKey = requestId,
		action = Action.SIGNAL,
		target = CommandTarget.Signal(signal = SignalKind.GPC, bindings = bindings),
		scope = Scope.DEVICE,
		expectedRevision = absence.state.revisions.device,
		observed = Observed(revisions = absence.state.revisions, pending = emptyList()),
		actor = ActorInfo(type = ActorType.SYSTEM),
		verification = act.verification,
		source = ActSource.SIGNAL,
		occurredAt = act.occurredAt,
		observedSignals = listOf(SignalKind.GPC),
	)
	val result = applyRestrictive(absence.state, syntheticAct, ctx.policy)
	return ReceiptPresenceResult(
		state = result.state,
		bindings = if (result.effective) bindings else emptyList(),
	)
}

private fun applyObserved(
	observed: SessionState,
	act: Act,
	ctx: TransitionContext,
): Transition =
	when (classifyAction(act.action)) {
		ActionClass.RESTRICTIVE -> applyRestrictive(observed, act, ctx.policy)
		ActionClass.EXPANDING -> applyExpanding(observed, act, ctx.policy, ctx.recordedAt ?: act.occurredAt)
		ActionClass.NEUTRAL -> {
			val target = act.target
			if (act.action == Action.ACKNOWLEDGE && target is CommandTarget.Notice) {
				commit(
					state = observed,
					act = act,
					candidate = observed.copy(
						acknowledgements = observed.acknowledgements + Acknowledgement(
							notice = target.notice,
							version = target.version,
							scope = act.scope,
							at = act.occurredAt,
						),
					),
					scope = act.scope,
				)
			} else {
				commit(observed, act, observed, act.scope)
			}
		}
	}

/**
 * Applies a single command [act] to [state] under [context], returning the next
 * [SessionState], whether the act took effect, and any refusal or fallback reason.
 *
 * Mirrors the TypeScript engine's `applyCommand`: restrictive acts apply immediately
 * (falling back to device scope when unauthenticated), while expanding acts enforce
 * verification, actor eligibility, two-step lift bindings, and covering-restriction
 * revision checks.
 */
public fun applyCommand(
	state: SessionState,
	act: Act,
	context: TransitionContext,
): Transition {
	if (actKey(act) in state.seen) {
		return reject(state, act, IneffectiveReason.DUPLICATE)
	}
	val absence = markAbsence(state, act)
	val receipt = applyReceiptPresence(absence, act, context)
	val transition = applyObserved(receipt.state, act, context)
	return if (receipt.bindings.isEmpty()) {
		transition
	} else {
		transition.copy(receiptBindings = receipt.bindings)
	}
}

/** Applies a sequence of acts from [seed], returning the final [SessionState]. */
internal fun reduceState(
	acts: List<Act>,
	context: TransitionContext,
	seed: SessionState = SessionState.initial(),
): SessionState {
	var state = seed
	for (act in acts) {
		state = applyCommand(state, act, context).state
	}
	return state
}

/**
 * Whether re-solicitation is allowed at [at] after a refusal at [refusedAt]: waits for
 * every `refusalMin` deadline and `reaskAfter`; never allowed without `reaskAfter`.
 */
internal fun canResolicit(refusedAt: String, policy: ResolvedPolicy, at: String): Boolean {
	val reaskAfter = policy.reaskAfter ?: return false
	val min = pickExact(refusedAt, policy.settings.refusalMin.orEmpty(), DeadlinePick.LATEST)
	if (min != null && compareToExact(at, min) < 0) {
		return false
	}
	return compareToExact(at, addExact(refusedAt, reaskAfter)) >= 0
}
