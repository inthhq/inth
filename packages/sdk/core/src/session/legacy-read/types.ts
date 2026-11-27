/**
 * Stored legacy record types and category vocabulary shared by the
 * stored-choice reader (`session/legacy-read`) and contract 1's consent
 * record model.
 *
 * This file has no imports of its own so subpaths that only need the
 * category vocabulary (`@inth/sdk/consent-categories`) pay no extra cost.
 */

/** Every category the runtime knows about, in stable display order. */
export const CONSENT_CATEGORIES = [
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
] as const;

/** One of {@link CONSENT_CATEGORIES}. */
export type CONSENT_CATEGORY = (typeof CONSENT_CATEGORIES)[number];

/** Every category the runtime knows about, including `necessary`. */
export type ConsentCategory = CONSENT_CATEGORY;

/** Categories a subject can decide on. `necessary` is never a choice. */
export type OptionalConsentCategory = Exclude<ConsentCategory, 'necessary'>;

/** Ordered list of optional categories. Order is stable for hashing. */
export const OPTIONAL_CONSENT_CATEGORIES = [
	'functionality',
	'experience',
	'measurement',
	'marketing',
] as const satisfies readonly OptionalConsentCategory[];

/**
 * Which policy contract a decision was confirmed against.
 *
 * - `choice-v1` binds to the versioned choice prompt fingerprint.
 * - `legacy-v2` comes from a v2 browser record. Its optional material
 *   fingerprint lives in the legacy hash domain and is only ever compared
 *   to a legacy material fingerprint, never to a choice prompt fingerprint.
 */
export type ChoiceBasis =
	| { kind: 'choice-v1'; fingerprint: string }
	| { kind: 'legacy-v2'; materialFingerprint?: string };

/** Latest decision for one optional category. */
export interface CategoryDecision {
	/** Raw explicit value. `false` is a denial and never ages. */
	value: boolean;
	/** Epoch milliseconds when this category was confirmed. */
	confirmedAt: number;
	/** Policy contract the confirmation was made under. */
	basis: ChoiceBasis;
	/**
	 * Explicit expiry deadline in epoch milliseconds for synced account grants,
	 * used instead of `confirmedAt + policy.choice.maxAgeMs`.
	 */
	expiresAt?: number;
}

/**
 * Explicit category choices. Absent keys are undecided; the evaluator
 * fills them from the policy default without writing them back.
 */
export interface ExplicitChoice {
	version: 3;
	categories: Partial<Record<OptionalConsentCategory, CategoryDecision>>;
}

/**
 * Local record that the current notice was explicitly dismissed. The same
 * record acknowledges a choice prompt that had no category to decide; it
 * then carries the choice fingerprint instead of the notice fingerprint.
 */
export interface NoticeDismissal {
	version: 1;
	/** Epoch milliseconds of the dismissal. */
	dismissedAt: number;
	/** Prompt fingerprint the dismissal was made against. */
	fingerprint: string;
}

/** Subject identifiers carried at the record's enclosing boundary. */
export interface ConsentSubject {
	subjectId?: string;
	externalId?: string;
	identityProvider?: string;
}

/**
 * What every opt-out withheld before the policy decided it. A record stored
 * without its own `categories` was made under this mapping and keeps it; a
 * rule that maps no GPC categories still uses it.
 */
export const LEGACY_OPT_OUT_CATEGORIES = [
	'marketing',
	'measurement',
] as const satisfies readonly OptionalConsentCategory[];

/**
 * Explicit non-IAB vendor denial list. Stored as denials so an empty list is
 * the common case and decodes without the vendor list. It has no policy basis
 * and does not expire with the category choice: a denial is protective and
 * stays until the subject changes it or a bulk action clears it.
 */
export interface VendorChoice {
	readonly version: 1;
	/** Epoch milliseconds when the vendor grants were last confirmed. */
	readonly confirmedAt: number;
	/**
	 * Sorted, de-duplicated ids of denied vendors. Empty once every denial
	 * was lifted; the record keeps its time so a newer "nothing denied"
	 * decision still wins a merge against an older denial. `null` on the
	 * snapshot means no vendor decision was ever made.
	 */
	readonly denied: readonly string[];
}
