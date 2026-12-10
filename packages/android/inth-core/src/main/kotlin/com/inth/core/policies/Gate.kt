package com.inth.core.policies

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Notice versions delivered to the visitor (mapping version hash to delivery instant)
 * and operation keys whose objection route has been delivered.
 */
public data class Deliveries(
	val notices: Map<String, String> = emptyMap(),
	val objectionRoutes: List<String> = emptyList(),
) {
	public companion object {
		/** Decodes [Deliveries] from a JSON string. */
		public fun decode(json: String): Deliveries = decode(parseJsonObject(json, "Deliveries"))

		/** Decodes [Deliveries] from a parsed [JsonObject]. */
		public fun decode(json: JsonObject): Deliveries {
			val ctx = "delivered"
			val noticesObj = json.reqObject("notices", ctx)
			val notices = LinkedHashMap<String, String>(noticesObj.size)
			for ((version, instantEl) in noticesObj) {
				notices[version] = instantEl.asReqString("$ctx.notices.$version")
			}
			val routes = json.reqStrings("objectionRoutes", ctx)
			return Deliveries(notices = notices, objectionRoutes = routes)
		}
	}
}

/** Inputs required to evaluate whether an operation may run at instant [at]. */
public data class GateInput(
	val policy: ResolvedPolicy,
	val state: SessionState,
	val delivered: Deliveries,
	val at: String,
	val scope: Scope = Scope.DEVICE,
	val semantics: List<String>? = null,
	val choicePurposes: List<Purpose>? = null,
)

/**
 * Reason an operation is closed by [gate]. Each subclass maps 1:1 to a wire `kind`
 * emitted by the TypeScript engine.
 */
public sealed class GateReason(public val kind: String) {
	/** An exercised privacy right blocks this operation. */
	public data class RightExercised(val right: String, val scope: Scope) : GateReason("right-exercised")

	/** An active GPC signal binding blocks this operation. */
	public data class SignalActive(
		val signal: SignalKind = SignalKind.GPC,
		val activity: Activity,
		val right: String,
	) : GateReason("signal-active")

	/** A required notice (first layer, settings link, or notice at collection) is undelivered or lapsed. */
	public data class NoticeUndelivered(val notice: String) : GateReason("notice-undelivered")

	/** The objection route for an objectable operation has not been delivered. */
	public data class ObjectionRouteUndelivered(val operation: String) : GateReason("objection-route-undelivered")

	/** The visitor objected to this operation or one of its purposes. */
	public data class Objected(val operation: String) : GateReason("objected")

	/** A standing migrated vendor denial closes this operation until an operation-level grant. */
	public data class MigratedDenial(val operation: String) : GateReason("migrated-denial")

	/** No valid grant satisfies a consent constraint. */
	public data class NoGrant(
		val purpose: Purpose,
		val grantBy: Actor,
		val activity: Activity? = null,
	) : GateReason("no-grant")

	/** Every candidate grant expired under `consentMax`. */
	public data class GrantExpired(val purpose: Purpose, val deadline: String) : GateReason("grant-expired")

	/** Every candidate grant predates `invalidateGrantsBefore`. */
	public data class GrantInvalidated(val purpose: Purpose, val before: String) : GateReason("grant-invalidated")

	/** A `prohibited` constraint forbids the operation unconditionally. */
	public data class Prohibited(val constraint: Constraint) : GateReason("prohibited")

	/** The queried operation key does not exist in the resolved policy. */
	public data class UnknownOperation(val operation: String) : GateReason("unknown-operation")

	/** The client lacks a required semantics flag for this operation. */
	public data class UnsupportedSemantics(val semantics: String) : GateReason("unsupported-semantics")

	/** Encodes this reason in the exact JSON shape used by the TypeScript engine. */
	internal fun toJsonElement(): JsonObject =
		buildJsonObject {
			put("kind", kind)
			when (val r = this@GateReason) {
				is RightExercised -> {
					put("right", r.right)
					put("scope", r.scope.wire)
				}
				is SignalActive -> {
					put("activity", r.activity.wire)
					put("right", r.right)
					put("signal", r.signal.wire)
				}
				is NoticeUndelivered -> put("notice", r.notice)
				is ObjectionRouteUndelivered -> put("operation", r.operation)
				is Objected -> put("operation", r.operation)
				is MigratedDenial -> put("operation", r.operation)
				is NoGrant -> {
					r.activity?.let { put("activity", it.wire) }
					put("grantBy", r.grantBy.wire)
					put("purpose", r.purpose.wire)
				}
				is GrantExpired -> {
					put("deadline", r.deadline)
					put("purpose", r.purpose.wire)
				}
				is GrantInvalidated -> {
					put("before", r.before)
					put("purpose", r.purpose.wire)
				}
				is Prohibited -> put("constraint", encodeConstraint(r.constraint))
				is UnknownOperation -> put("operation", r.operation)
				is UnsupportedSemantics -> put("semantics", r.semantics)
			}
		}
}

/** Outcome of [gate] for a single operation. */
public data class GateResult(
	val open: Boolean,
	val reasons: List<GateReason>,
	/** Earliest instant the outcome can change without a new act, or null when none within year 9999. */
	val nextChangeAt: String?,
)

internal enum class NoticeKind {
	FIRST_LAYER,
	SETTINGS_LINK,
	NOTICE_AT_COLLECTION,
}

internal fun grantGranularity(policy: ResolvedPolicy, purpose: Purpose): GrantGranularity =
	policy.index.granularity[purpose] ?: GrantGranularity.PURPOSE

internal fun actorMeets(by: GrantBy, actor: Actor): Boolean =
	when (actor) {
		Actor.GUARDIAN -> by == GrantBy.GUARDIAN
		Actor.SELF -> by == GrantBy.SUBJECT
		Actor.PERSON -> true
	}

internal fun noticeKind(notice: NoticeVersion): NoticeKind =
	when {
		notice.id == SETTINGS_LINK_NOTICE -> NoticeKind.SETTINGS_LINK
		notice.placement == NoticePlacement.FIRST_LAYER -> NoticeKind.FIRST_LAYER
		else -> NoticeKind.NOTICE_AT_COLLECTION
	}

internal fun settingsLinkShown(policy: ResolvedPolicy, notice: NoticeVersion): Boolean {
	val ops = policy.index.operations
	return notice.operations.any { key -> ops[key]?.synthetic == false }
}

internal fun currentNotice(input: GateInput, kind: NoticeKind, key: String): NoticeVersion? =
	input.policy.notices.firstOrNull { n ->
		noticeKind(n) == kind && n.scope == input.scope && key in n.operations
	}

private fun settingsLinkDelivered(input: GateInput, key: String): Boolean {
	val link = currentNotice(input, NoticeKind.SETTINGS_LINK, key) ?: return false
	return settingsLinkShown(input.policy, link) && link.version in input.delivered.notices
}

private fun firstLayerRouteDelivered(input: GateInput, key: String): Boolean {
	if (input.policy.settings.objectionPlacement == ObjectionPlacement.FIRST_LAYER ||
		(input.policy.settings.firstLayerFloor ?: FirstLayer.NONE) == FirstLayer.NONE
	) {
		return false
	}
	val notice = currentNotice(input, NoticeKind.FIRST_LAYER, key) ?: return false
	return notice.version in input.delivered.notices
}

private class NoticeStatus(
	val current: Boolean,
	val until: ExactInstant?,
	val id: String,
)

private fun noticeStatus(input: GateInput, key: String, atExact: () -> ExactInstant): NoticeStatus {
	val notice = currentNotice(input, NoticeKind.FIRST_LAYER, key)
	if (notice == null) {
		val link = currentNotice(input, NoticeKind.SETTINGS_LINK, key)
		if (link != null) {
			return NoticeStatus(
				current = settingsLinkDelivered(input, key),
				until = null,
				id = link.id,
			)
		}
	}
	val id = notice?.id ?: "first-layer"
	val deliveredAt = notice?.let { input.delivered.notices[it.version] }
		?: return NoticeStatus(current = false, until = null, id = id)
	val until = pickExact(deliveredAt, input.policy.settings.noticeRepeat.orEmpty(), DeadlinePick.EARLIEST)
	return NoticeStatus(
		current = until == null || compareExact(atExact(), until) < 0,
		until = until,
		id = id,
	)
}

internal fun collectionNoticeDelivered(input: GateInput, key: String): Boolean {
	if (input.policy.settings.noticeAtCollection != true) return true
	val notice = currentNotice(input, NoticeKind.NOTICE_AT_COLLECTION, key) ?: return false
	return notice.version in input.delivered.notices
}

private fun siteRouteDelivered(input: GateInput, key: String): Boolean =
	key in input.delivered.objectionRoutes ||
		settingsLinkDelivered(input, key) ||
		firstLayerRouteDelivered(input, key)

private fun routeDelivered(input: GateInput, op: ResolvedOperation): Boolean {
	if (!op.synthetic) return siteRouteDelivered(input, op.key)
	val purpose = op.purposes.firstOrNull()
	val site = input.policy.operations.filter { o ->
		!o.synthetic && purpose != null && purpose in o.purposes
	}
	val every = site.isNotEmpty() && site.all { siteRouteDelivered(input, it.key) }
	val link = currentNotice(input, NoticeKind.SETTINGS_LINK, op.key)
	if (link != null) {
		return every && site.any { it.key in link.operations }
	}
	return op.key in input.delivered.objectionRoutes ||
		every ||
		(site.isEmpty() && firstLayerRouteDelivered(input, op.key))
}

private fun objected(state: SessionState, op: ResolvedOperation): Boolean =
	state.objections.any { o ->
		o.operation == op.key || op.purposes.any { q -> o.operation == syntheticKey(q) }
	}

private fun refusedAfter(refusals: List<Refusal>, grant: Grant, key: String, c: Constraint): Boolean =
	refusals.any { r ->
		if (r.seq <= grant.seq) {
			false
		} else if (r.activity != null) {
			c.separate && r.target == key && r.purpose == c.purpose && r.activity == c.activity
		} else {
			r.target == key || r.target == syntheticKey(c.purpose)
		}
	}

private fun grantCovers(input: GateInput, grant: Grant, op: ResolvedOperation, c: Constraint): Boolean {
	if (!actorMeets(grant.by, c.grantBy)) return false
	if (c.separate) {
		return grant.target == op.key && grant.purpose == c.purpose && grant.activity == c.activity
	}
	if (grant.activity != null) return false
	if (op.synthetic || grantGranularity(input.policy, c.purpose) == GrantGranularity.OPERATION) {
		return grant.target == op.key
	}
	return grant.target == op.key || grant.target == syntheticKey(c.purpose)
}

internal class ConstraintOutcome(
	val reasons: List<GateReason>,
	val expiresAt: ExactInstant?,
)

internal fun siteOperationBlockReason(input: GateInput, key: String): GateReason? {
	val blocked = blockedByRestrictions(input, key)
	if (blocked.isNotEmpty()) return blocked[0]
	val prohibited = input.policy.index.constraints[key].orEmpty().firstOrNull { it.requirement == Requirement.PROHIBITED }
	if (prohibited != null) return GateReason.Prohibited(prohibited)
	return null
}

private fun siteConsentOperations(policy: ResolvedPolicy, purpose: Purpose): List<ResolvedOperation> {
	val constraintsByOp = policy.index.constraints
	return policy.operations.filter { op ->
		!op.synthetic && !isSyntheticKey(op.key) &&
			constraintsByOp[op.key].orEmpty().any { c ->
				c.purpose == purpose && c.requirement == Requirement.CONSENT
			}
	}
}

private fun directConsentReason(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint,
	atExact: () -> ExactInstant,
): ConstraintOutcome {
	val state = input.state
	val policy = input.policy
	val consentMax = policy.settings.consentMax.orEmpty()
	val before = policy.settings.invalidateGrantsBefore?.get(c.purpose)
	val beforeExact = before?.let(::parseInstant)

	var failure: GateReason? = null
	var latest: ExactInstant? = null
	for (grant in state.grants) {
		if (!grantCovers(input, grant, op, c) || refusedAfter(state.refusals, grant, op.key, c)) {
			continue
		}
		val deadline = pickExact(grant.at, consentMax, DeadlinePick.EARLIEST)
		if (deadline != null && compareExact(atExact(), deadline) >= 0) {
			failure = GateReason.GrantExpired(purpose = c.purpose, deadline = wireInstant(deadline))
			continue
		}
		if (before != null && beforeExact != null && compareExact(parseInstant(grant.at), beforeExact) <= 0) {
			failure = GateReason.GrantInvalidated(purpose = c.purpose, before = before)
			continue
		}
		if (deadline == null) {
			return ConstraintOutcome(emptyList(), null)
		}
		if (latest == null || compareExact(deadline, latest) > 0) {
			latest = deadline
		}
	}
	if (latest != null) {
		return ConstraintOutcome(emptyList(), latest)
	}
	if (failure != null) {
		return ConstraintOutcome(listOf(failure), null)
	}
	return ConstraintOutcome(
		reasons = listOf(
			GateReason.NoGrant(
				purpose = c.purpose,
				grantBy = c.grantBy,
				activity = if (c.separate) c.activity else null,
			),
		),
		expiresAt = null,
	)
}

private fun actorRank(actor: Actor): Int =
	when (actor) {
		Actor.GUARDIAN -> 2
		Actor.SELF -> 1
		Actor.PERSON -> 0
	}

private fun preferConsentFailure(existing: GateReason?, incoming: GateReason): GateReason {
	if (existing == null) return incoming
	if (existing is GateReason.UnsupportedSemantics) return existing
	if (incoming is GateReason.UnsupportedSemantics) return incoming
	if (incoming !is GateReason.NoGrant) return existing
	if (existing !is GateReason.NoGrant || actorRank(incoming.grantBy) > actorRank(existing.grantBy)) {
		return incoming
	}
	return existing
}

private fun consentReason(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint,
	atExact: () -> ExactInstant,
): ConstraintOutcome {
	if (!op.synthetic || c.separate || grantGranularity(input.policy, c.purpose) != GrantGranularity.OPERATION) {
		return directConsentReason(input, op, c, atExact)
	}
	val allSiteOps = siteConsentOperations(input.policy, c.purpose)
	if (allSiteOps.isEmpty()) {
		return directConsentReason(input, op, c, atExact)
	}
	val siteOps = allSiteOps.filter { siteOperationBlockReason(input, it.key) == null }
	if (siteOps.isEmpty()) {
		val blockReason = allSiteOps.firstOrNull()?.let { siteOperationBlockReason(input, it.key) }
			?: GateReason.NoGrant(
				purpose = c.purpose,
				grantBy = c.grantBy,
				activity = null,
			)
		return ConstraintOutcome(reasons = listOf(blockReason), expiresAt = null)
	}
	val constraintsByOp = input.policy.index.constraints
	val supported = input.semantics?.toHashSet()
	var allOpsOpen = true
	var opsEarliest: ExactInstant? = null
	var opsFailure: GateReason? = null
	for (siteOp in siteOps) {
		if (supported != null) {
			for (flag in siteOp.requires.orEmpty()) {
				if (flag !in supported) {
					allOpsOpen = false
					opsFailure = preferConsentFailure(opsFailure, GateReason.UnsupportedSemantics(flag))
				}
			}
		}
		val opConstraints = constraintsByOp[siteOp.key].orEmpty()
		if (migratedDenial(input.state, siteOp, opConstraints)) {
			allOpsOpen = false
			if (opsFailure == null) {
				opsFailure = GateReason.MigratedDenial(siteOp.key)
			}
		}
		val siteConstraints = opConstraints.filter { sc ->
			sc.purpose == c.purpose && sc.requirement == Requirement.CONSENT
		}
		val hasOrdinary = siteConstraints.any { !it.separate }
		val checks =
			if (hasOrdinary && c.grantBy != Actor.PERSON && siteConstraints.none { !it.separate && it.grantBy == c.grantBy }) {
				siteConstraints + c
			} else {
				siteConstraints
			}
		for (sc in checks) {
			val outcome = directConsentReason(input, siteOp, sc, atExact)
			val reason = outcome.reasons.firstOrNull()
			if (reason != null) {
				allOpsOpen = false
				opsFailure = preferConsentFailure(opsFailure, reason)
			} else if (outcome.expiresAt != null && (opsEarliest == null || compareExact(outcome.expiresAt, opsEarliest) < 0)) {
				opsEarliest = outcome.expiresAt
			}
		}
	}
	if (allOpsOpen) {
		return ConstraintOutcome(emptyList(), opsEarliest)
	}
	return ConstraintOutcome(
		reasons = listOf(
			opsFailure ?: GateReason.NoGrant(
				purpose = c.purpose,
				grantBy = c.grantBy,
				activity = null,
			),
		),
		expiresAt = null,
	)
}

internal fun migratedDenial(
	state: SessionState,
	op: ResolvedOperation,
	constraints: List<Constraint>,
): Boolean {
	if (constraints.all { it.requirement == Requirement.EXEMPT }) return false
	return state.refusals.any { r ->
		r.migrated == true && r.target == op.key &&
			state.grants.none { g -> g.seq > r.seq && g.activity == null && g.target == op.key }
	}
}

internal fun blockedByRestrictions(input: GateInput, key: String): MutableList<GateReason> {
	val policy = input.policy
	val state = input.state
	val reasons = ArrayList<GateReason>()
	for (right in policy.rights) {
		if (right.targets.none { it.operation == key }) continue
		for (exercised in state.rights) {
			if (exercised.right == right.id) {
				reasons.add(GateReason.RightExercised(right = right.id, scope = exercised.scope))
			}
		}
	}
	val rightsById = policy.index.rightsById
	for (signal in state.signals) {
		if (signal.optedBackInAt != null) continue
		val bound = policy.signals.any { b -> b.activity == signal.activity && b.right == signal.right }
		if (!bound) continue
		val right = rightsById[signal.right]
		if (right != null && right.targets.any { t -> t.operation == key && t.activity == signal.activity }) {
			reasons.add(GateReason.SignalActive(signal = SignalKind.GPC, activity = signal.activity, right = signal.right))
		}
	}
	return reasons
}

internal fun exactConstraintReasons(
	input: GateInput,
	op: ResolvedOperation,
	c: Constraint,
	atExact: () -> ExactInstant,
): ConstraintOutcome =
	when (c.requirement) {
		Requirement.EXEMPT, Requirement.OPT_OUT -> ConstraintOutcome(emptyList(), null)
		Requirement.NOTICE -> {
			val notice = noticeStatus(input, op.key, atExact)
			ConstraintOutcome(
				reasons = if (notice.current) emptyList() else listOf(GateReason.NoticeUndelivered(notice.id)),
				expiresAt = if (notice.current) notice.until else null,
			)
		}
		Requirement.CAN_OBJECT -> {
			val reasons = ArrayList<GateReason>(3)
			val notice = noticeStatus(input, op.key, atExact)
			if (!notice.current) reasons.add(GateReason.NoticeUndelivered(notice.id))
			if (!routeDelivered(input, op)) reasons.add(GateReason.ObjectionRouteUndelivered(op.key))
			if (objected(input.state, op)) reasons.add(GateReason.Objected(op.key))
			ConstraintOutcome(reasons = reasons, expiresAt = if (notice.current) notice.until else null)
		}
		Requirement.CONSENT -> consentReason(input, op, c, atExact)
		Requirement.PROHIBITED -> ConstraintOutcome(listOf(GateReason.Prohibited(c)), null)
	}

internal fun constraintReasons(input: GateInput, op: ResolvedOperation, c: Constraint): ConstraintOutcome {
	var parsedAt: ExactInstant? = null
	return exactConstraintReasons(input, op, c) { parsedAt ?: parseInstant(input.at).also { parsedAt = it } }
}

/**
 * Evaluates whether [operation] may run under [input] at `input.at`.
 *
 * Returns [GateResult.open] as `true` only when every restriction, notice, semantics flag,
 * migrated denial, and constraint on [operation] holds, along with deduplicated blocking
 * reasons and the earliest instant the outcome can change without a new act.
 */
public fun gate(operation: String, input: GateInput): GateResult {
	val index = input.policy.index
	val op = index.operations[operation]
		?: return GateResult(
			open = false,
			reasons = listOf(GateReason.UnknownOperation(operation)),
			nextChangeAt = null,
		)
	val constraints = index.constraints[operation].orEmpty()
	val reasons = blockedByRestrictions(input, operation)
	input.semantics?.let { flags ->
		val supported = flags.toHashSet()
		for (flag in op.requires.orEmpty()) {
			if (flag !in supported) {
				reasons.add(GateReason.UnsupportedSemantics(flag))
			}
		}
	}
	if (!collectionNoticeDelivered(input, operation)) {
		reasons.add(
			GateReason.NoticeUndelivered(
				currentNotice(input, NoticeKind.NOTICE_AT_COLLECTION, operation)?.id ?: NOTICE_AT_COLLECTION_ID,
			),
		)
	}
	if (migratedDenial(input.state, op, constraints)) {
		reasons.add(GateReason.MigratedDenial(operation))
	}
	var parsedAt: ExactInstant? = null
	val atExact: () -> ExactInstant = { parsedAt ?: parseInstant(input.at).also { parsedAt = it } }
	var next: ExactInstant? = null
	for (c in constraints) {
		val outcome = exactConstraintReasons(input, op, c, atExact)
		reasons.addAll(outcome.reasons)
		val expiresAt = outcome.expiresAt
		if (expiresAt != null && (next == null || compareExact(expiresAt, next) < 0)) {
			next = expiresAt
		}
	}
	val unique = reasons.distinct()
	return GateResult(
		open = unique.isEmpty(),
		reasons = unique,
		nextChangeAt = next?.let(::toInstant),
	)
}

/** Advisory check: true when no exercised right or active signal binding blocks [activity]. */
internal fun allows(activity: Activity, input: GateInput): Boolean {
	val policy = input.policy
	val state = input.state
	val exercised = policy.rights.any { right ->
		activity in right.activities && state.rights.any { r -> r.right == right.id }
	}
	if (exercised) return false
	val signalled = state.signals.any { s ->
		s.optedBackInAt == null &&
			s.activity == activity &&
			policy.signals.any { b -> b.activity == s.activity && b.right == s.right }
	}
	return !signalled
}
