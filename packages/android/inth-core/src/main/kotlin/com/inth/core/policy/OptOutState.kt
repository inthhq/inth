package com.inth.core.policy

import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentModel
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.OptOutHolder
import com.inth.core.model.OptOutMethod
import com.inth.core.model.OptOutRecord
import com.inth.core.policies.Purpose
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.Scope
import com.inth.core.policies.SessionState

/**
 * Minimum wait before asking a visitor who opted out to opt back in.
 * Uses 366 days in milliseconds so a leap year is still at least 12 months
 * under California regulations (section 7026(k)).
 */
const val OPT_OUT_REPROMPT_WAIT_MS: Long = 366L * 86_400_000L

/** Restriction reason labels carried on [ConsentSnapshot.restrictions]. */
object RestrictionReasons {
	const val EXPLICIT_DENIAL: String = "explicit-denial"
	const val GPC: String = "gpc"
	const val OPT_OUT: String = "opt-out"
	const val STRICT_SCOPE: String = "strict-scope"
}

/** How an honored opt-out was recorded or is currently enforced. */
enum class OptOutVia(val wireName: String) {
	SIGNAL("signal"),
	REQUEST("request"),
}

/** Why this device cannot lift the opt-out locally right now. */
enum class OptOutLock(val wireName: String) {
	GPC_ACTIVE("gpc-active"),
	HELD_BY_ACCOUNT("held-by-account"),
}

/**
 * Headless opt-out display state derived from a [ConsentSnapshot] and its active [ResolvedPolicy].
 */
data class ResolvedOptOutState(
	/** The active policy offers an opt-out right. */
	val available: Boolean,
	/** A right or signal restriction is currently held. */
	val honored: Boolean,
	/** How it was honored: a GPC signal, or the visitor's own request. `null` when not honored. */
	val via: OptOutVia?,
	/** Why this device cannot lift it locally right now, or `null`. */
	val lock: OptOutLock?,
	/** Categories the opt-out switches off under the active policy. */
	val categories: List<ConsentCategory>,
	/** Category that decides an opt-out under the active policy, or `null`. */
	val decidingCategory: ConsentCategory?,
	/** Earliest time an opt-in prompt is allowed (the 12-month rule), or `null`. */
	val optInPromptAllowedAt: Long?,
)

private fun Purpose.toConsentCategory(): ConsentCategory =
	when (this) {
		Purpose.NECESSARY -> ConsentCategory.NECESSARY
		Purpose.FUNCTIONALITY -> ConsentCategory.FUNCTIONALITY
		Purpose.EXPERIENCE -> ConsentCategory.EXPERIENCE
		Purpose.MEASUREMENT -> ConsentCategory.MEASUREMENT
		Purpose.MARKETING -> ConsentCategory.MARKETING
	}

/** Derives [ResolvedOptOutState] from the policy session's [ResolvedPolicy] and [SessionState]. */
fun resolveOptOutState(
	snapshot: ConsentSnapshot,
	policy: ResolvedPolicy?,
	sessionState: SessionState? = null,
): ResolvedOptOutState {
	val activePolicy = if (snapshot.policyPending) null else policy
	val available = activePolicy?.rights?.isNotEmpty() == true || snapshot.model == ConsentModel.OPT_OUT
	val targetCategories = activePolicy?.rights
		?.flatMap { r -> r.targets.map { it.purpose.toConsentCategory() } }
		?.filter { it.optional }
		?.distinct()
		?: emptyList()
	val categories = targetCategories.ifEmpty {
		if (available) listOf(ConsentCategory.MARKETING) else emptyList()
	}
	val decidingCategory = when {
		ConsentCategory.MARKETING in categories -> ConsentCategory.MARKETING
		ConsentCategory.MEASUREMENT in categories -> ConsentCategory.MEASUREMENT
		else -> categories.firstOrNull()
	}

	val hasSignal = sessionState?.signals?.any { it.liftedAt == null } == true ||
		(snapshot.privacySignals.gpc.active && activePolicy?.signals?.isNotEmpty() == true)
	val liveRightIds = activePolicy?.rights?.map { it.id }?.toHashSet()
	val exercisedRights = sessionState?.rights.orEmpty().let { rights ->
		if (liveRightIds != null) rights.filter { it.right in liveRightIds } else rights
	}
	val optOut = snapshot.optOut
	val honored = optOut != null || exercisedRights.isNotEmpty() || hasSignal
	if (!honored) {
		return ResolvedOptOutState(
			available = available,
			honored = false,
			via = null,
			lock = null,
			categories = categories,
			decidingCategory = decidingCategory,
			optInPromptAllowedAt = null,
		)
	}

	val heldByAccount = optOut?.heldBy == OptOutHolder.PERSON ||
		optOut?.heldBy == OptOutHolder.BOTH ||
		exercisedRights.any { it.scope == Scope.KNOWN_PERSON }
	val lock = when {
		hasSignal -> OptOutLock.GPC_ACTIVE
		heldByAccount -> OptOutLock.HELD_BY_ACCOUNT
		else -> null
	}
	val via = if (optOut?.method == OptOutMethod.GPC || lock == OptOutLock.GPC_ACTIVE) {
		OptOutVia.SIGNAL
	} else {
		OptOutVia.REQUEST
	}
	return ResolvedOptOutState(
		available = available,
		honored = true,
		via = via,
		lock = lock,
		categories = categories,
		decidingCategory = decidingCategory,
		optInPromptAllowedAt = optOut?.let { it.recordedAt + OPT_OUT_REPROMPT_WAIT_MS },
	)
}

/** Overload for callers that already resolved [state] from the same snapshot and policy. */
fun resolveCategoryOptOutLock(
	snapshot: ConsentSnapshot,
	state: ResolvedOptOutState,
	category: ConsentCategory,
): OptOutLock? {
	if (!category.optional) {
		return null
	}
	if (RestrictionReasons.GPC in snapshot.restrictions[category.wireName].orEmpty()) {
		return OptOutLock.GPC_ACTIVE
	}
	if (state.decidingCategory == category && state.lock != null) {
		return state.lock
	}
	return null
}

/** Whether the visitor is opted out of sale, sharing, and targeted advertising right now. */
fun isOptedOut(
	snapshot: ConsentSnapshot,
	policy: ResolvedPolicy?,
	categories: List<ConsentCategory>? = null,
	sessionState: SessionState? = null,
): Boolean {
	if (snapshot.optOut != null || sessionState?.rights?.isNotEmpty() == true) {
		return true
	}
	if (sessionState?.signals?.any { it.liftedAt == null } == true) {
		return true
	}
	if (categories != null) {
		return categories.any { !snapshot.effectivePermissions[it] }
	}
	val state = resolveOptOutState(snapshot, policy, sessionState)
	val deciding = state.decidingCategory
	return deciding != null && !snapshot.effectivePermissions[deciding]
}
