package com.inth.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Consent model the runtime enforces.
 *
 * `iab` is a rule this core reads and evaluates: the categories it governs stay denied
 * until a valid explicit choice grants them, which is what the evaluator in `@inth/sdk-core`
 * already does for `iab` and for `opt-in` alike. See [runtimeModel] for what the snapshot
 * reports while one is in force.
 */
@Serializable
enum class ConsentModel(val wireName: String) {
	@SerialName("opt-in")
	OPT_IN("opt-in"),

	@SerialName("opt-out")
	OPT_OUT("opt-out"),

	@SerialName("iab")
	IAB("iab"),

	@SerialName("none")
	NONE("none"),
	;

	/**
	 * The model this device reports while a rule of this kind is in force.
	 *
	 * Port of `deriveModel` in `packages/sdk/core/src/policy.ts`, with the web's `iabEnabled`
	 * argument answered for good: an IAB rule runs as `iab` on the web only once
	 * `@inth/sdk-iab` is installed, and a device has nothing to install in that place. It has no
	 * registered CMP ID to put in a TC String, no per-vendor vector to assert, and no
	 * `IABTCF_*` bus to publish, so a snapshot reading `iab` would promise the vendor-side
	 * record this build cannot produce. The web's own answer for that situation is the
	 * honest one: the categories behave as `opt-in`, so the snapshot reports `opt-in` and so
	 * does the `model` of a save built from it. The resolution still names the
	 * matched IAB policy, so nothing about which rule matched is hidden.
	 *
	 * A report, not a permission. Every decision is evaluated by the policies session.
	 */
	val runtimeModel: ConsentModel
		get() = if (this == IAB) OPT_IN else this

	companion object {
		/** Parse a wire model name, returning `null` for unknown values. */
		fun fromWireName(value: String?): ConsentModel? = entries.firstOrNull { it.wireName == value }
	}
}

/** Which UI surface the adapter should render. `null` means undecided. */
@Serializable
enum class ActiveUI(val wireName: String) {
	@SerialName("none")
	NONE("none"),

	@SerialName("banner")
	BANNER("banner"),

	@SerialName("dialog")
	DIALOG("dialog"),
	;

	companion object {
		/** Parse a wire value, returning `null` for unknown values. */
		fun fromWireName(value: String?): ActiveUI? = entries.firstOrNull { it.wireName == value }
	}
}

/** A prompt surface whose first appearance the core timestamps. Web `PromptSurface`. */
enum class PromptSurface(val wireName: String) {
	BANNER("banner"),
	DIALOG("dialog"),
}

/** The action a consent commit represents. */
@Serializable
enum class ConsentAction(val wireName: String) {
	@SerialName("all")
	ALL("all"),

	@SerialName("necessary")
	NECESSARY("necessary"),

	@SerialName("custom")
	CUSTOM("custom"),
	;

	companion object {
		/** Parse a wire value, returning `null` for unknown values. */
		fun fromWireName(value: String?): ConsentAction? = entries.firstOrNull { it.wireName == value }
	}
}

/**
 * Why the kernel owes the subject a prompt, in the kernel's own vocabulary.
 *
 * `PromptPurpose` cannot carry this: it says only whether a record exists, so a
 * receipt that lapsed and a fingerprint that moved collapse into one answer.
 * `deriveChoiceRequirement` in `packages/sdk/core/src/consent-record/evaluate.ts`
 * keeps all three apart, and `evaluation-opt-in-grant-expired` is the fixture
 * that decides it, so the collapse is now a visible failure rather than a free
 * choice the wire projection could make quietly.
 */
@Serializable
enum class PromptReason(val wireName: String) {
	@SerialName("missing")
	MISSING("missing"),

	@SerialName("policy-changed")
	POLICY_CHANGED("policy-changed"),

	@SerialName("expired")
	EXPIRED("expired"),
	;

	companion object {
		/** Parse a wire value, returning `null` for unknown values. */
		fun fromWireName(value: String?): PromptReason? = entries.firstOrNull { it.wireName == value }
	}
}

/** Why the current prompt is being shown. */
@Serializable
enum class PromptPurpose(val wireName: String) {
	@SerialName("initial")
	INITIAL("initial"),

	@SerialName("update")
	UPDATE("update"),
	;

	companion object {
		/** Parse a wire value, returning `null` for unknown values. */
		fun fromWireName(value: String?): PromptPurpose? = entries.firstOrNull { it.wireName == value }
	}
}

/** Why a category is restricted regardless of grants or defaults. */
@Serializable
enum class RestrictionReason(val wireName: String) {
	@SerialName("explicit-denial")
	EXPLICIT_DENIAL("explicit-denial"),

	@SerialName("strict-scope")
	STRICT_SCOPE("strict-scope"),

	@SerialName("gpc")
	GPC("gpc"),

	@SerialName("opt-out")
	OPT_OUT("opt-out"),
	;

	companion object {
		/** Parse a wire value, returning `null` for unknown values. */
		fun fromWireName(value: String?): RestrictionReason? = entries.firstOrNull { it.wireName == value }
	}
}
