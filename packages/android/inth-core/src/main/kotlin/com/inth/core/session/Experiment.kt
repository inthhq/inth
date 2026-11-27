package com.inth.core.session

import com.inth.core.policies.canonicalize
import com.inth.core.policies.optString
import com.inth.core.policies.parseJsonObject
import com.inth.core.spi.KeyValueStore
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Implicit base-theme arm of every [ConsentExperiment]. */
public const val CONTROL_ARM: String = "control"

/** Who selected the active arm of a [ConsentExperiment]. */
public enum class ExperimentAssignedBy(public val wire: String) {
	HOST("host"),
	INTH("inth"),
}

/**
 * One non-control arm of a [ConsentExperiment].
 *
 * Policies-session arms may vary look (`theme` tokens and `consentActions` styles) only.
 */
public data class ConsentExperimentArm(
	val theme: Map<String, Any?>? = null,
)

/**
 * A/B experiment configuration for a policies consent session.
 *
 * Arms vary look ([ConsentExperimentArm.theme]) only. [CONTROL_ARM] is the base
 * theme and must not be listed in [arms].
 */
public data class ConsentExperiment(
	val id: String,
	val arms: Map<String, ConsentExperimentArm>,
	/** Fixed arm chosen by the host; skips random split and local arm persistence. */
	val arm: String? = null,
	/** Relative weights per arm (including `control`); defaults to equal weight across all arms. */
	val split: Map<String, Double>? = null,
)

/** Assigned arm for a configured [ConsentExperiment]. */
public data class ExperimentAssignment(
	val id: String,
	val arm: String,
	val assignedBy: ExperimentAssignedBy,
)

private val ALLOWED_THEME_KEYS: Set<String> = setOf(
	"colors",
	"consentActions",
	"dark",
	"motion",
	"radius",
	"shadows",
	"slots",
	"spacing",
	"typography",
)

private val ALLOWED_ACTION_KEYS: Set<String> = setOf(
	"accept",
	"customize",
	"default",
	"dismiss",
	"primary",
	"reject",
)

internal val WARNED_IMPRESSION_STATUSES: Set<Int> = setOf(400, 404, 413)

private fun hasControlOrLoneSurrogate(value: String): Boolean {
	var i = 0
	while (i < value.length) {
		val code = value[i].code
		if (code <= 0x1f || (code in 0x7f..0x9f)) return true
		if (code in 0xd800..0xdbff) {
			if (i + 1 < value.length && value[i + 1].code in 0xdc00..0xdfff) {
				i += 2
				continue
			}
			return true
		}
		if (code in 0xdc00..0xdfff) return true
		i += 1
	}
	return false
}

private fun armNamesOf(experiment: ConsentExperiment): List<String> =
	buildList {
		add(CONTROL_ARM)
		for (name in experiment.arms.keys) {
			if (name != CONTROL_ARM) add(name)
		}
	}

private fun isArm(experiment: ConsentExperiment, name: String): Boolean =
	name == CONTROL_ARM || experiment.arms.containsKey(name)

private fun validateArmTheme(label: String, armName: String, theme: Map<String, Any?>) {
	val badThemeKeys = theme.entries
		.filter { it.value != null }
		.map { it.key }
		.filter { it !in ALLOWED_THEME_KEYS }
	if (badThemeKeys.isNotEmpty()) {
		val listed = badThemeKeys.joinToString(", ") { "`theme.$it`" }
		throw IllegalArgumentException(
			"$label arm \"$armName\": unsupported field $listed. Policies-session experiment arms may vary theme tokens and action styles only.",
		)
	}
	val consentActions = theme["consentActions"]
	if (consentActions != null) {
		if (consentActions !is Map<*, *>) {
			throw IllegalArgumentException(
				"$label arm \"$armName\": `theme.consentActions` must be a map.",
			)
		}
		val badActions = consentActions.entries
			.filter { it.value != null }
			.map { it.key.toString() }
			.filter { it !in ALLOWED_ACTION_KEYS }
		if (badActions.isNotEmpty()) {
			val listed = badActions.joinToString(", ") { "`theme.consentActions.$it`" }
			throw IllegalArgumentException(
				"$label arm \"$armName\": unsupported action style $listed.",
			)
		}
	}
}

/**
 * Validates [experiment] for a policies session, throwing [IllegalArgumentException]
 * naming the experiment, arm, and invalid field on any violation.
 */
public fun validateSessionExperiment(experiment: ConsentExperiment) {
	if (experiment.id.isEmpty() || experiment.id.length > V3_EXPERIMENT_MAX_CHARS) {
		throw IllegalArgumentException(
			"inth experiment \"${experiment.id}\": `id` must be 1..$V3_EXPERIMENT_MAX_CHARS characters.",
		)
	}
	val label = "inth experiment \"${experiment.id}\""
	if (hasControlOrLoneSurrogate(experiment.id)) {
		throw IllegalArgumentException(
			"$label: `id` must not contain control characters or unpaired surrogates.",
		)
	}
	if (experiment.arms.containsKey(CONTROL_ARM)) {
		throw IllegalArgumentException(
			"$label: `control` is your base theme; do not list it in `arms`.",
		)
	}
	if (experiment.arm != null && !isArm(experiment, experiment.arm)) {
		throw IllegalArgumentException(
			"$label: arm \"${experiment.arm}\" is not `control` or one of `arms`.",
		)
	}
	if (experiment.arm == null && experiment.split != null) {
		val unknown = experiment.split.keys.filter { !isArm(experiment, it) }
		if (unknown.isNotEmpty()) {
			val listed = unknown.joinToString(", ") { "\"$it\"" }
			val verb = if (unknown.size == 1) "is not an arm" else "are not arms"
			throw IllegalArgumentException("$label: split names $listed, which $verb.")
		}
		var total = 0.0
		for (weight in experiment.split.values) {
			if (!weight.isFinite()) {
				throw IllegalArgumentException(
					"$label: split must give at least one arm a finite positive weight.",
				)
			}
			total += maxOf(0.0, weight)
		}
		if (!(total > 0.0) || !total.isFinite()) {
			throw IllegalArgumentException(
				"$label: split must give at least one arm a finite positive weight.",
			)
		}
	}
	for ((armName, arm) in experiment.arms) {
		if (armName.isEmpty() || armName.length > V3_EXPERIMENT_MAX_CHARS) {
			throw IllegalArgumentException(
				"$label: arm name \"$armName\" must be 1..$V3_EXPERIMENT_MAX_CHARS characters.",
			)
		}
		if (hasControlOrLoneSurrogate(armName)) {
			throw IllegalArgumentException(
				"$label: arm name \"$armName\" must not contain control characters or unpaired surrogates.",
			)
		}
		if (arm.theme != null) {
			validateArmTheme(label, armName, arm.theme)
		}
	}
}

private fun readStoredExperimentArm(store: KeyValueStore?): V3CommandBatchExperiment? {
	if (store == null) return null
	val raw = try {
		store.read(SessionStoreKeys.EXPERIMENT)
	} catch (_: Exception) {
		return null
	} ?: return null
	return try {
		val obj = parseJsonObject(raw, "experimentArm")
		val id = obj.optString("id", "experimentArm") ?: return null
		val arm = obj.optString("arm", "experimentArm") ?: return null
		V3CommandBatchExperiment(id = id, arm = arm)
	} catch (_: Exception) {
		null
	}
}

/**
 * Assigns an arm for [experiment]: host-fixed [ConsentExperiment.arm] wins; else
 * persisted arm for the same experiment id; else weighted pick over `["control", ...arms]`.
 */
public fun assignSessionExperiment(
	experiment: ConsentExperiment,
	store: KeyValueStore? = null,
	random: () -> Double = { Math.random() },
): ExperimentAssignment {
	if (experiment.arm != null) {
		return ExperimentAssignment(
			id = experiment.id,
			arm = experiment.arm,
			assignedBy = ExperimentAssignedBy.HOST,
		)
	}
	val stored = readStoredExperimentArm(store)
	if (stored != null && stored.id == experiment.id && isArm(experiment, stored.arm)) {
		return ExperimentAssignment(
			id = experiment.id,
			arm = stored.arm,
			assignedBy = ExperimentAssignedBy.INTH,
		)
	}
	val names = armNamesOf(experiment)
	val split = experiment.split
	val weights = names.map { name ->
		if (split != null) maxOf(0.0, split[name] ?: 0.0) else 1.0
	}
	val total = weights.sum()
	var point = random() * total
	for ((index, name) in names.withIndex()) {
		point -= weights[index]
		if (point < 0.0) {
			return ExperimentAssignment(
				id = experiment.id,
				arm = name,
				assignedBy = ExperimentAssignedBy.INTH,
			)
		}
	}
	return ExperimentAssignment(
		id = experiment.id,
		arm = names.lastOrNull() ?: CONTROL_ARM,
		assignedBy = ExperimentAssignedBy.INTH,
	)
}

/**
 * Persists an Inth-assigned arm once the first layer is shown. Host-assigned arms
 * are not persisted. Best-effort; never throws.
 */
internal fun persistSessionExperimentArm(
	assignment: ExperimentAssignment,
	store: KeyValueStore?,
) {
	if (assignment.assignedBy != ExperimentAssignedBy.INTH || store == null) return
	val encoded = canonicalize(
		buildJsonObject {
			put("arm", assignment.arm)
			put("id", assignment.id)
		},
	)
	try {
		if (!store.writeDurably(SessionStoreKeys.EXPERIMENT, encoded)) {
			store.write(SessionStoreKeys.EXPERIMENT, encoded)
		}
	} catch (_: Exception) {
		// Best effort.
	}
}

/** Theme overrides of [assignment] for [experiment], or `null` for `control` / unset. */
public fun experimentThemeFor(
	experiment: ConsentExperiment?,
	assignment: ExperimentAssignment?,
): Map<String, Any?>? {
	if (experiment == null || assignment == null || assignment.id != experiment.id) return null
	if (assignment.arm == CONTROL_ARM) return null
	return experiment.arms[assignment.arm]?.theme
}

internal fun isValidExperimentRef(ref: V3CommandBatchExperiment): Boolean =
	ref.id.isNotEmpty() &&
		ref.id.length <= V3_EXPERIMENT_MAX_CHARS &&
		ref.arm.isNotEmpty() &&
		ref.arm.length <= V3_EXPERIMENT_MAX_CHARS
