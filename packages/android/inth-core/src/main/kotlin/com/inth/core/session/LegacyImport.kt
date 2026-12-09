package com.inth.core.session

import com.inth.core.InthInternalApi
import com.inth.core.SubjectIdGenerator
import com.inth.core.policies.Act
import com.inth.core.policies.ActSource
import com.inth.core.policies.Action
import com.inth.core.policies.Activity
import com.inth.core.policies.ActorInfo
import com.inth.core.policies.ActorType
import com.inth.core.policies.CommandTarget
import com.inth.core.policies.GrantBy
import com.inth.core.policies.Observed
import com.inth.core.policies.Purpose
import com.inth.core.policies.ROOT_REVISION
import com.inth.core.policies.Requirement
import com.inth.core.policies.ResolvedPolicy
import com.inth.core.policies.Scope
import com.inth.core.policies.ScopeRevisions
import com.inth.core.policies.Verification
import com.inth.core.policies.parseJsonObject
import com.inth.core.spi.KeyValueStore
import com.inth.core.store.InthStoreKeys
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull

/** One category decision read from an old Android SDK stored snapshot envelope. */
@InthInternalApi
public data class LegacyCategoryChoice(
	val value: Boolean,
	val confirmedAt: Long,
)

/** Old opt-out record read from an old Android SDK stored snapshot envelope. */
@InthInternalApi
public data class LegacyOptOutRecord(
	val rights: List<String>,
	val recordedAt: Long,
)

/** Old vendor denials read from a legacy record. */
@InthInternalApi
public data class LegacyVendorChoice(
	val denied: List<String>,
	val confirmedAt: Long,
)

/**
 * Legacy records extracted once from the old Android SDK's `com.inth.snapshot`
 * and `com.inth.subject` slots on upgrade.
 */
@InthInternalApi
public data class LegacyRecords(
	val subjectId: String? = null,
	val externalId: String? = null,
	val categories: Map<Purpose, LegacyCategoryChoice> = emptyMap(),
	val vendors: LegacyVendorChoice? = null,
	val optOut: LegacyOptOutRecord? = null,
	val noticeDismissedAt: Long? = null,
) {
	public val hasChoices: Boolean
		get() = categories.isNotEmpty() || (vendors?.denied?.isNotEmpty() == true) || optOut != null
}

/** Result of importing [LegacyRecords] against a [ResolvedPolicy], matching `importV3`. */
@InthInternalApi
public data class LegacyImportResult(
	val restrictions: List<Act>,
	val legacyDecisions: Map<String, StoredDecision>,
	val imported: Boolean,
)

private val RIGHT_ACTIVITIES: Map<String, Activity> = mapOf(
	"sale" to Activity.SALE,
	"share" to Activity.SHARE,
	"targeted_ads" to Activity.TARGETED_ADS,
	"limit_sensitive" to Activity.SENSITIVE_USE,
)

/**
 * The old SDK stored an opt-out locally with an empty rights list until the
 * backend answered, treating an empty list as all three opt-out rights.
 */
private val DEFAULT_OPT_OUT_RIGHTS: List<String> = listOf(
	"sale",
	"share",
	"targeted_ads",
)

private fun safeIso(ms: Long): String =
	try {
		if (ms in -62_135_596_800_000L..253_402_300_799_999L) formatIsoMillis(ms)
		else formatIsoMillis(0L)
	} catch (_: Exception) {
		formatIsoMillis(0L)
	}

private fun migrationAct(
	action: Action,
	target: CommandTarget,
	occurredAt: String,
	requestId: String,
): Act =
	Act(
		requestId = requestId,
		action = action,
		target = target,
		scope = Scope.DEVICE,
		expectedRevision = "pending:none",
		observed = Observed(
			revisions = ScopeRevisions(device = ROOT_REVISION, knownPerson = ROOT_REVISION),
			pending = emptyList(),
		),
		actor = ActorInfo(type = ActorType.SYSTEM),
		verification = Verification.LEGACY,
		source = ActSource.MIGRATION,
		occurredAt = occurredAt,
	)

private fun optOutRightsOf(policy: ResolvedPolicy, purpose: Purpose): List<String> {
	val declared = policy.operations.filter { !it.synthetic }.map { it.key }.toHashSet()
	val optOut = policy.constraints
		.filter { it.requirement == Requirement.OPT_OUT && it.operation in declared }
		.map { "${it.operation}|${it.activity.wire}" }
		.toHashSet()
	return policy.rights
		.filter { right ->
			right.targets.any { t -> t.purpose == purpose && "${t.operation}|${t.activity.wire}" in optOut }
		}
		.map { it.id }
}

/**
 * Imports v3 / old Android SDK records against [policy], matching
 * `packages/sdk/core/src/session/legacy-import.model.ts`:
 * - Refused categories become `migration` `refuse` acts + opt-out right acts where applicable.
 * - Granted categories become `legacy` decisions for server confirmation on `/state`.
 * - Vendor denials of known declared operations become `migration` `refuse` acts.
 * - Opt-out records exercise matching policy rights by activity.
 */
@InthInternalApi
public fun importLegacyRecords(
	records: LegacyRecords,
	policy: ResolvedPolicy,
): LegacyImportResult {
	val restrictions = ArrayList<Act>()
	val legacyDecisions = LinkedHashMap<String, StoredDecision>()
	val optedOut = LinkedHashMap<String, String>()

	for ((purpose, choice) in records.categories) {
		val at = safeIso(choice.confirmedAt)
		val requestId = "v3:${purpose.wire}"
		if (choice.value) {
			legacyDecisions[
				decisionKey("purpose:${purpose.wire}", purpose, null, GrantBy.SUBJECT, Scope.DEVICE),
			] = StoredDecision(
				value = true,
				at = at,
				requestId = requestId,
				status = StoredDecisionStatus.LEGACY,
			)
		} else {
			restrictions.add(
				migrationAct(
					action = Action.REFUSE,
					target = CommandTarget.Purposes(listOf(purpose)),
					occurredAt = at,
					requestId = requestId,
				),
			)
			for (rightId in optOutRightsOf(policy, purpose)) {
				optedOut[rightId] = at
			}
		}
	}

	val known = policy.operations.filter { !it.synthetic }.map { it.key }.toHashSet()
	val vendors = records.vendors
	if (vendors != null) {
		val at = safeIso(vendors.confirmedAt)
		for (vendor in vendors.denied) {
			if (vendor !in known) continue
			restrictions.add(
				migrationAct(
					action = Action.REFUSE,
					target = CommandTarget.Operations(listOf(vendor)),
					occurredAt = at,
					requestId = "v3:vendor:$vendor",
				),
			)
		}
	}

	val optOut = records.optOut
	if (optOut != null) {
		val rights = optOut.rights.ifEmpty { DEFAULT_OPT_OUT_RIGHTS }
		val activities = rights.mapNotNull { RIGHT_ACTIVITIES[it] }.toHashSet()
		val at = safeIso(optOut.recordedAt)
		for (right in policy.rights) {
			if (right.activities.any { it in activities }) {
				optedOut[right.id] = at
			}
		}
	}

	for (right in policy.rights) {
		val at = optedOut[right.id] ?: continue
		restrictions.add(
			migrationAct(
				action = Action.OPT_OUT,
				target = CommandTarget.Right(right.id),
				occurredAt = at,
				requestId = "v3:opt-out:${right.id}",
			),
		)
	}

	return LegacyImportResult(
		restrictions = restrictions,
		legacyDecisions = legacyDecisions,
		imported = restrictions.isNotEmpty() || legacyDecisions.isNotEmpty(),
	)
}

/**
 * Reads old Android SDK records from `com.inth.snapshot` and `com.inth.subject`
 * (tolerant of all historical Android SDK shapes: v3 `SnapshotEnvelope` with
 * `explicitChoice.consents` + `confirmedAt`, `optOut`, `noticeDismissal`,
 * wire-shaped `explicitChoice.categories`, and standalone `com.inth.subject`).
 * Returns null if nothing usable exists.
 */
@InthInternalApi
public fun readLegacyAndroidRecords(store: KeyValueStore): LegacyRecords? {
	var subjectId: String? = null
	var externalId: String? = null

	val rawSubject = try {
		store.read(InthStoreKeys.SUBJECT)
	} catch (_: Exception) {
		null
	}
	if (!rawSubject.isNullOrBlank()) {
		try {
			val sObj = parseJsonObject(rawSubject, "legacySubject")
			val id = (sObj["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content
				?: (sObj["subjectId"] as? JsonPrimitive)?.takeIf { it.isString }?.content
			if (id != null && SubjectIdGenerator.isValid(id)) {
				subjectId = id
				externalId = (sObj["externalId"] as? JsonPrimitive)?.takeIf { it.isString }?.content
			}
		} catch (_: Exception) {
			// Ignore malformed legacy subject
		}
	}

	val rawSnapshot = try {
		store.read(InthStoreKeys.SNAPSHOT)
	} catch (_: Exception) {
		null
	}
	if (rawSnapshot.isNullOrBlank()) {
		return if (subjectId != null) LegacyRecords(subjectId = subjectId, externalId = externalId) else null
	}

	return try {
		val root = parseJsonObject(rawSnapshot, "legacySnapshotEnvelope")
		// Refuse pre-correction envelopes with retired fields `test` or `msa`
		val snapshot = (root["snapshot"] as? JsonObject) ?: root
		val overrides = snapshot["overrides"] as? JsonObject
		if (overrides != null && ("test" in overrides || "msa" in overrides)) {
			return if (subjectId != null) LegacyRecords(subjectId = subjectId, externalId = externalId) else null
		}
		val signals = snapshot["privacySignals"] as? JsonObject
		if (signals != null && "msa" in signals) {
			return if (subjectId != null) LegacyRecords(subjectId = subjectId, externalId = externalId) else null
		}

		if (subjectId == null) {
			val sObj = snapshot["subject"] as? JsonObject
			val id = (sObj?.get("id") as? JsonPrimitive)?.takeIf { it.isString }?.content
				?: (sObj?.get("subjectId") as? JsonPrimitive)?.takeIf { it.isString }?.content
			if (id != null && SubjectIdGenerator.isValid(id)) {
				subjectId = id
				externalId = (sObj?.get("externalId") as? JsonPrimitive)?.takeIf { it.isString }?.content
			}
		}

		val categories = LinkedHashMap<Purpose, LegacyCategoryChoice>()
		val choiceObj = snapshot["explicitChoice"] as? JsonObject
		if (choiceObj != null) {
			val actionAt = (choiceObj["actionAt"] as? JsonPrimitive)?.longOrNull ?: 0L
			val confirmedAtMap = choiceObj["confirmedAt"] as? JsonObject
			// Shape A: Kotlin Android SDK `ExplicitChoice { consents: { marketing: true }, actionAt, confirmedAt }`
			val consentsObj = choiceObj["consents"] as? JsonObject
			if (consentsObj != null) {
				for ((key, el) in consentsObj) {
					val normalizedKey = if (key == "measurement") "analytics" else key
					val purpose = Purpose.fromWireOrNull(normalizedKey) ?: continue
					if (purpose == Purpose.NECESSARY) continue
					if (key == "measurement" && categories.containsKey(purpose)) continue
					val value = (el as? JsonPrimitive)?.booleanOrNull ?: continue
					val confirmedAt = (confirmedAtMap?.get(key) as? JsonPrimitive)?.longOrNull ?: actionAt
					categories[purpose] = LegacyCategoryChoice(value = value, confirmedAt = confirmedAt)
				}
			}
			// Shape B: Wire / v3 `StoredConsentEnvelope { categories: { marketing: { value, confirmedAt } } }`
			val catsObj = choiceObj["categories"] as? JsonObject
			if (catsObj != null) {
				for ((key, el) in catsObj) {
					val normalizedKey = if (key == "measurement") "analytics" else key
					val purpose = Purpose.fromWireOrNull(normalizedKey) ?: continue
					if (purpose == Purpose.NECESSARY) continue
					if (key == "measurement" && categories.containsKey(purpose)) continue
					val entry = el as? JsonObject ?: continue
					val value = (entry["value"] as? JsonPrimitive)?.booleanOrNull ?: continue
					val confirmedAt = (entry["confirmedAt"] as? JsonPrimitive)?.longOrNull ?: actionAt
					categories[purpose] = LegacyCategoryChoice(value = value, confirmedAt = confirmedAt)
				}
			}
		}

		// Opt-out record
		var optOut: LegacyOptOutRecord? = null
		val optOutObj = snapshot["optOut"] as? JsonObject
		if (optOutObj != null) {
			val rightsArr = optOutObj["rights"] as? JsonArray
			if (rightsArr != null) {
				val rights = rightsArr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }
				val recordedAt = (optOutObj["recordedAt"] as? JsonPrimitive)?.longOrNull ?: 0L
				optOut = LegacyOptOutRecord(rights = rights, recordedAt = recordedAt)
			}
		}

		// Notice dismissal
		val noticeDismissalObj = root["noticeDismissal"] as? JsonObject
		val noticeDismissedAt = (noticeDismissalObj?.get("dismissedAt") as? JsonPrimitive)?.longOrNull

		val result = LegacyRecords(
			subjectId = subjectId,
			externalId = externalId,
			categories = categories,
			optOut = optOut,
			noticeDismissedAt = noticeDismissedAt,
		)
		if (result.subjectId != null || result.hasChoices || result.noticeDismissedAt != null) result else null
	} catch (_: Exception) {
		if (subjectId != null) LegacyRecords(subjectId = subjectId, externalId = externalId) else null
	}
}
