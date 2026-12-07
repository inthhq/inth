package com.inth.core.policy

import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentModel
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.OptOutHolder
import com.inth.core.model.OptOutMethod
import com.inth.core.model.OptOutRecord
import com.inth.core.model.OptOutRight
import com.inth.core.policies.Activity
import com.inth.core.policies.Purpose
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.RightRestriction
import com.inth.core.policies.Scope
import com.inth.core.policies.SessionState
import com.inth.core.policies.SignalRestriction
import com.inth.core.session.parseIsoToEpochMs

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

/** Whether a held opt-out covers this device only or the person's account too. Web's `OptOutReceiptScope`, whose `browser` means this device in an app. */
enum class OptOutReceiptScope(val wireName: String) {
	BROWSER("browser"),
	ACCOUNT("account"),
}

/** How a held opt-out reached this device. Web's `OptOutReceiptSource`. */
enum class OptOutReceiptSource(val wireName: String) {
	/** The person asked on this device. */
	CLICK("click"),

	/** A privacy signal holds it and no right was pressed. */
	GPC("gpc"),

	/** The person's account holds it. */
	ACCOUNT("account"),

	/** An API call recorded it. */
	API("api"),
}

/**
 * Headless opt-out display state derived from a [ConsentSnapshot] and its active [ResolvedPolicy],
 * with the receipt web's `OptOutState` carries.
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
	/** Who holds it: [OptOutReceiptScope.ACCOUNT] when the person's scope does. `null` when not opted out. */
	val scope: OptOutReceiptScope? = null,
	/** How it reached this device. `null` when not opted out. */
	val source: OptOutReceiptSource? = null,
	/** Epoch milliseconds of the latest exercise or signal, or `null`. */
	val at: Long? = null,
	/** The request id of the latest opt-out this device sent, else of the latest one held, or `null`. */
	val reference: String? = null,
	/** Refused rights in canonical order, read from the held rights' activities. */
	val rights: List<OptOutRight> = emptyList(),
) {
	/** A right is exercised or a signal holds one. Web's receipt name for [honored]. */
	val optedOut: Boolean get() = honored
}

/** The receipt part of [ResolvedOptOutState]: web's `OptOutReceipt` without `optedOut`. */
private data class OptOutReceipt(
	val scope: OptOutReceiptScope,
	val source: OptOutReceiptSource,
	val at: Long?,
	val reference: String?,
	val rights: List<OptOutRight>,
)

private fun Activity.toOptOutRight(): OptOutRight? =
	when (this) {
		Activity.SALE -> OptOutRight.SALE
		Activity.SHARE -> OptOutRight.SHARE
		Activity.TARGETED_ADS -> OptOutRight.TARGETED_ADS
		else -> null
	}

private fun parseEpochMsOrNull(instant: String): Long? = runCatching { parseIsoToEpochMs(instant) }.getOrNull()

/**
 * The receipt web's `resolveSessionOptOut` derives on the policies session from the held rights,
 * the signals the policy binds, and this device's log.
 */
private fun sessionReceipt(
	policy: ResolvedPolicy,
	sessionState: SessionState,
	rights: List<RightRestriction>,
	signals: List<SignalRestriction>,
): OptOutReceipt {
	val accountHeld = rights.any { it.scope == Scope.KNOWN_PERSON } || signals.any { it.scope == Scope.KNOWN_PERSON }
	val localRequestIds = sessionState.log.filter { it.effective }.map { it.requestId }.toHashSet()
	val source = when {
		rights.isEmpty() && signals.isNotEmpty() -> OptOutReceiptSource.GPC
		rights.any { it.scope == Scope.DEVICE || it.requestId in localRequestIds } -> OptOutReceiptSource.CLICK
		accountHeld -> OptOutReceiptSource.ACCOUNT
		else -> OptOutReceiptSource.CLICK
	}

	var latestAt: Long? = null
	var latestRef: String? = null
	var latestLocalAt: Long? = null
	var latestLocalRef: String? = null
	fun record(iso: String, requestId: String) {
		val ms = parseEpochMsOrNull(iso)
		if (ms != null && (latestAt == null || ms >= latestAt!!)) {
			latestAt = ms
			latestRef = requestId.ifEmpty { null }
		} else if (latestRef == null && requestId.isNotEmpty()) {
			latestRef = requestId
		}
		if (requestId in localRequestIds && requestId.isNotEmpty() &&
			(latestLocalRef == null || (ms != null && (latestLocalAt == null || ms >= latestLocalAt!!)))
		) {
			latestLocalAt = ms
			latestLocalRef = requestId
		}
	}
	rights.forEach { record(it.at, it.requestId) }
	signals.forEach { record(it.firstSeenAt, it.requestId) }

	val rightById = policy.rights.associateBy { it.id }
	val named = HashSet<OptOutRight>()
	for (entry in rights) {
		rightById[entry.right]?.activities?.mapNotNullTo(named) { it.toOptOutRight() }
	}
	for (entry in signals) {
		entry.activity.toOptOutRight()?.let(named::add)
		rightById[entry.right]?.activities?.mapNotNullTo(named) { it.toOptOutRight() }
	}
	return OptOutReceipt(
		scope = if (accountHeld) OptOutReceiptScope.ACCOUNT else OptOutReceiptScope.BROWSER,
		source = source,
		at = latestAt,
		reference = latestLocalRef ?: latestRef,
		rights = OptOutRight.entries.filter { it in named },
	)
}

/** Web's `resolveOptOutReceipt` for a held record with no local receipt data. */
private fun recordReceipt(optOut: OptOutRecord): OptOutReceipt {
	val device = optOut.heldBy == OptOutHolder.DEVICE
	return OptOutReceipt(
		scope = if (device) OptOutReceiptScope.BROWSER else OptOutReceiptScope.ACCOUNT,
		source = when {
			device && optOut.method == OptOutMethod.BUTTON -> OptOutReceiptSource.CLICK
			device && optOut.method == OptOutMethod.GPC -> OptOutReceiptSource.GPC
			optOut.method == OptOutMethod.API -> OptOutReceiptSource.API
			else -> OptOutReceiptSource.ACCOUNT
		},
		at = optOut.recordedAt,
		reference = null,
		// Web names rights only once a backend answer confirmed them.
		rights = emptyList(),
	)
}

private fun Purpose.toConsentCategory(): ConsentCategory =
	when (this) {
		Purpose.NECESSARY -> ConsentCategory.NECESSARY
		Purpose.FUNCTIONALITY -> ConsentCategory.FUNCTIONALITY
		Purpose.EXPERIENCE -> ConsentCategory.EXPERIENCE
		Purpose.ANALYTICS -> ConsentCategory.ANALYTICS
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
		ConsentCategory.ANALYTICS in categories -> ConsentCategory.ANALYTICS
		else -> categories.firstOrNull()
	}

	val hasSignal = sessionState?.signals?.any { it.optedBackInAt == null } == true ||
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
	val boundSignals = sessionState?.signals.orEmpty().filter { signal ->
		signal.optedBackInAt == null &&
			activePolicy?.signals?.any { it.activity == signal.activity && it.right == signal.right } == true
	}
	val receipt = when {
		activePolicy != null && sessionState != null && (exercisedRights.isNotEmpty() || boundSignals.isNotEmpty()) ->
			sessionReceipt(activePolicy, sessionState, exercisedRights, boundSignals)
		optOut != null -> recordReceipt(optOut)
		else -> OptOutReceipt(
			scope = if (heldByAccount) OptOutReceiptScope.ACCOUNT else OptOutReceiptScope.BROWSER,
			source = if (via == OptOutVia.SIGNAL) OptOutReceiptSource.GPC else OptOutReceiptSource.CLICK,
			at = null,
			reference = null,
			rights = emptyList(),
		)
	}
	return ResolvedOptOutState(
		available = available,
		honored = true,
		via = via,
		lock = lock,
		categories = categories,
		decidingCategory = decidingCategory,
		optInPromptAllowedAt = optOut?.let { it.recordedAt + OPT_OUT_REPROMPT_WAIT_MS },
		scope = receipt.scope,
		source = receipt.source,
		at = receipt.at,
		reference = receipt.reference,
		rights = receipt.rights,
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
	if (sessionState?.signals?.any { it.optedBackInAt == null } == true) {
		return true
	}
	if (categories != null) {
		return categories.any { !snapshot.effectivePermissions[it] }
	}
	val state = resolveOptOutState(snapshot, policy, sessionState)
	val deciding = state.decidingCategory
	return deciding != null && !snapshot.effectivePermissions[deciding]
}
