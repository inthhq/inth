/**
 * The snapshot a banner or dialog save commits, computed in the tap's own
 * task, before any of the kernel's code has loaded.
 *
 * A deferred root keeps the kernel, and even the commit path's chunk
 * (`./early-commit.ts`), out of the page's first load. Waiting for either
 * on a tap holds the visitor's choice back by a download. This module is
 * small enough for the first-load chunk: for a visitor with no stored
 * choice under a choice prompt, it computes the snapshot
 * `commands.save('all' | 'none' | selection)` would commit, so the page
 * reads the choice and its scripts start at the tap.
 *
 * It covers only the case where that is a short calculation, and returns
 * `null` for anything else; the caller then waits for `planEarlyCommit` or
 * the kernel. Within that case it must equal `planEarlyCommit`'s snapshot
 * field for field; a test compares them across policies.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import {
	OPTIONAL_CONSENT_CATEGORIES,
	optOutDecidingCategory,
} from '../consent-record/types';
import type {
	CategoryDecision,
	ConsentSubject,
	EvaluationPolicy,
	ExplicitChoice,
	OptionalConsentCategory,
	RestrictionReason,
} from '../consent-record/types';
import type { AllConsentNames } from '../consent/consent-types';
import { readCookieValueFromHeader } from '../libs/cookie/read-cookie-value-from-header';
import { PENDING_TAP_KEY } from '../libs/page-globals';
import { resolveStorageKeys } from '../libs/storage-keys';
import { generateUuidV7 } from '../libs/subject-uuid.model';
import type { StorageConfig } from '../modules/persistence/persistence.model';

export { generateUuidV7 } from '../libs/subject-uuid.model';
export {
	canonicalChoicePurposes,
	declaredConsentCategories,
} from '../session/choice-purposes.model';

/** Latest valid epoch milliseconds, as the record validator reads them. */
const MAX_DATE_MS = 8_640_000_000_000_000;

/**
 * Whether a save that confirms categories with `confirmed` under `policy`
 * records a new durable opt-out (given no record is already held).
 *
 * @internal
 */
export const saveRecordsOptOut = function saveRecordsOptOut(
	policy: Pick<EvaluationPolicy, 'gpcDenyCategories' | 'model' | 'scope'>,
	confirmed: (category: OptionalConsentCategory) => boolean | undefined,
	hasOptOut = false
): boolean {
	const deciding = optOutDecidingCategory(policy);
	return (
		!hasOptOut &&
		policy.model === 'opt-out' &&
		deciding !== null &&
		confirmed(deciding) === false
	);
};

/**
 * Whether only the kernel can record a save from `snapshot`: a policies
 * session (contract 2), whose v4 records only its session writes, no
 * matched policy or a pending one, an IAB or external CMP decision, an
 * experiment, or declared or denied vendors.
 *
 * @param snapshot - The snapshot the page renders from.
 * @returns `true` when the kernel has to record the save.
 * @internal
 */
export const kernelOnly = function kernelOnly(
	snapshot: ConsentSnapshot
): boolean {
	return (
		snapshot.contract === 2 ||
		snapshot.resolution.status !== 'matched' ||
		snapshot.policyPending ||
		snapshot.userConsentPending === true ||
		snapshot.hasAccountLayer === true ||
		Boolean(snapshot.externalPermissions) ||
		snapshot.model === 'iab' ||
		snapshot.evaluationPolicy.model === 'none' ||
		Boolean(snapshot.experiment) ||
		snapshot.experimentPending ||
		snapshot.optOut !== null ||
		// A bulk action also decides vendors; the kernel records that.
		(snapshot.vendors?.declared.length ?? 0) > 0 ||
		(snapshot.vendorChoice?.denied.length ?? 0) > 0
	);
};

/**
 * Whether storage holds a clear epoch. A record written after a clear
 * carries it, which only persistence reads; the kernel records those.
 *
 * @param storageConfig - The runtime's storage configuration.
 * @returns `true` when a clear was stored.
 * @internal
 */
export const hasStoredClearEpoch = function hasStoredClearEpoch(
	storageConfig?: StorageConfig
): boolean {
	const key = resolveStorageKeys(storageConfig).epoch;
	try {
		if ((window.localStorage?.getItem(key) ?? null) !== null) {
			return true;
		}
	} catch {
		// Blocked storage: the cookie still tells.
	}
	try {
		return readCookieValueFromHeader(document.cookie, key) !== undefined;
	} catch {
		return false;
	}
};

/** @internal */
export interface InstantCommitInput {
	/** The snapshot the page renders from. */
	snapshot: ConsentSnapshot;
	/**
	 * `'all'` for accept, `'none'` for reject, or the categories a
	 * preference form saves, as `commands.save` takes them.
	 */
	choice: unknown;
	/** Epoch milliseconds of the tap. */
	actionAt: number;
	/** The clock now. Defaults to `Date.now()`. */
	now?: number;
	/**
	 * The subject id to record when the visitor has none, generated ahead of
	 * the tap. Generated here when absent.
	 */
	subjectId?: string;
}

/** What an instant commit records. @internal */
export interface InstantCommit {
	/** The snapshot the kernel would hold after the save. */
	snapshot: ConsentSnapshot;
	/** The snapshot it was computed from. */
	previous: ConsentSnapshot;
	/** The subject id the save records; pass it on to `planEarlyCommit`. */
	subjectId: string;
	/** The evaluation time used. */
	now: number;
}

/**
 * The category values a save input records, as `resolveSaveSelection` and
 * `recordCategoryPatch` read them for a visitor with no stored choice, or
 * `null` when the record helper would reject them.
 */
const selectionValues = function selectionValues(
	snapshot: ConsentSnapshot,
	choice: unknown
): Map<OptionalConsentCategory, boolean> | null {
	const policy = snapshot.evaluationPolicy;
	const ruleScope = snapshot.policyRule.scope;
	let entries: [string, unknown][];
	if (choice === 'all' || choice === 'none') {
		const displayed = policy.choiceScope;
		const keys = displayed.length === ruleScope.length ? ruleScope : displayed;
		entries = keys.map((key) => [
			key,
			ruleScope.includes(key) ? choice === 'all' : undefined,
		]);
	} else if (
		typeof choice === 'object' &&
		choice !== null &&
		!Array.isArray(choice) &&
		[Object.prototype, null].includes(Object.getPrototypeOf(choice))
	) {
		entries = Object.getOwnPropertyNames(choice).map((key) => [
			key,
			(choice as Record<string, unknown>)[key],
		]);
	} else {
		return null;
	}
	const values = new Map<OptionalConsentCategory, boolean>();
	for (const [key, value] of entries) {
		if (key === 'necessary' && value === true) {
			continue;
		}
		if (
			!OPTIONAL_CONSENT_CATEGORIES.includes(key as never) ||
			typeof value !== 'boolean' ||
			(value && !policy.scope.includes(key as OptionalConsentCategory))
		) {
			return null;
		}
		values.set(key as OptionalConsentCategory, value);
	}
	return values.size ? values : null;
};

/**
 * Whether a save from `before` at `actionAt` is the case
 * {@link planInstantCommit} covers, before the input is checked.
 *
 * @param before - The snapshot the page renders from.
 * @param actionAt - Epoch milliseconds of the tap.
 * @returns `true` when an instant commit can apply.
 * @internal
 */
export const isShortCase = function isShortCase(
	before: ConsentSnapshot,
	actionAt: number,
	now: number
): boolean {
	const policy = before.evaluationPolicy;
	const gpc = before.overrides.gpc ?? before.privacySignals.gpc.detected;
	return !(
		kernelOnly(before) ||
		before.explicitChoice !== null ||
		policy.prompt !== 'choice' ||
		policy.choiceScope.length === 0 ||
		gpc ||
		before.privacySignals.gpc.active ||
		before.iab?.authority ||
		!Number.isSafeInteger(actionAt) ||
		actionAt < 0 ||
		actionAt > now ||
		actionAt > MAX_DATE_MS
	);
};

/** What `evaluateConsentRecord` derives from the choice. */
interface ChoiceEvaluation {
	permissions: Record<string, boolean>;
	restrictions: Partial<Record<OptionalConsentCategory, RestrictionReason[]>>;
	/** The choice answers the choice prompt. */
	answered: boolean;
	nextDeadline: number | null;
}

/**
 * `evaluateConsentRecord` for a choice made now, with no privacy signal and
 * no earlier decision, so every decision is valid until `expiresAt`.
 */
const evaluateChoice = function evaluateChoice(
	policy: EvaluationPolicy,
	values: Map<OptionalConsentCategory, boolean>,
	expiresAt: number | null
): ChoiceEvaluation {
	const { choiceScope } = policy;
	const permissions: Record<string, boolean> = { necessary: true };
	const restrictions: ChoiceEvaluation['restrictions'] = {};
	let refused = false;
	let decided = true;
	for (const category of OPTIONAL_CONSENT_CATEGORIES) {
		const value = values.get(category);
		const inScope = policy.scope.includes(category);
		const reasons: RestrictionReason[] = [];
		if (value === false) {
			reasons.push('explicit-denial');
		}
		if (!inScope && policy.scopeMode === 'strict') {
			reasons.push('strict-scope');
		}
		let permitted = inScope
			? policy.model === 'opt-out' || value === true
			: policy.scopeMode === 'permissive';
		if (reasons.length > 0) {
			permitted = false;
			restrictions[category] = reasons;
		}
		permissions[category] = permitted;
		if (choiceScope.includes(category)) {
			refused ||= reasons.length > 0;
			decided &&= value !== undefined;
		}
	}
	const answered = refused || decided;
	// A grant's expiry matters when it changes a permission (not under
	// opt-out; `none` is the kernel's), or a satisfied choice prompt.
	const expiring = policy.scope.some(
		(category) =>
			values.get(category) === true &&
			(policy.model !== 'opt-out' ||
				(answered && !refused && choiceScope.includes(category)))
	);
	return {
		answered,
		nextDeadline: expiring ? expiresAt : null,
		permissions,
		restrictions,
	};
};

/** Whether two permission maps hold the same values. */
const sameFlags = function sameFlags(
	left: Record<string, boolean>,
	right: Record<string, boolean>
): boolean {
	const keys = Object.keys(left);
	return (
		keys.length === Object.keys(right).length &&
		keys.every((key) => left[key] === right[key])
	);
};

/** Whether two restriction maps hold the same reasons. */
const sameReasons = function sameReasons(
	left: ConsentSnapshot['restrictions'],
	right: ConsentSnapshot['restrictions']
): boolean {
	return OPTIONAL_CONSENT_CATEGORIES.every(
		(category) =>
			(left[category] ?? []).join(',') === (right[category] ?? []).join(',')
	);
};

/** The subject a save records, as `saveSubject` builds it. */
const recordedSubject = function recordedSubject(
	before: ConsentSnapshot,
	subjectId: string | undefined
): ConsentSubject & { subjectId: string } {
	const subject = {
		...before.subject,
		subjectId: before.subject?.subjectId ?? subjectId ?? generateUuidV7(),
	};
	const { user } = before;
	if (user?.externalId) {
		subject.externalId = user.externalId;
		if (user.identityProvider) {
			subject.identityProvider = user.identityProvider;
		}
	}
	return subject;
};

/**
 * The snapshot `commands.save(choice)` would commit, or `null` when this
 * is not the short case: only the kernel can record it, the visitor has a
 * stored choice, the prompt is not a choice with something to decide, a
 * privacy signal is active, or the input would be rejected. The subject id
 * is generated here when the visitor has none.
 *
 * @param input - The rendered snapshot and the tap.
 * @internal
 */
export const planInstantCommit = function planInstantCommit(
	input: InstantCommitInput
): InstantCommit | null {
	const before = input.snapshot;
	const now = input.now ?? Date.now();
	const { actionAt } = input;
	if (!isShortCase(before, actionAt, now)) {
		return null;
	}
	const policy = before.evaluationPolicy;
	const maxAge = policy.choice.maxAgeMs;
	const expiresAt = maxAge === null ? null : actionAt + maxAge;
	const values = selectionValues(before, input.choice);
	// A decision that expires at once is the kernel's to judge.
	if (!values || (expiresAt !== null && now >= expiresAt)) {
		return null;
	}
	if (saveRecordsOptOut(policy, (c) => values.get(c))) {
		// Refusing the deciding category records a durable opt-out in the kernel.
		return null;
	}

	const categories: ExplicitChoice['categories'] = {};
	for (const [category, value] of values) {
		categories[category] = {
			basis: { fingerprint: policy.choice.fingerprint, kind: 'choice-v1' },
			confirmedAt: actionAt,
			value,
		} satisfies CategoryDecision;
	}
	const evaluation = evaluateChoice(policy, values, expiresAt);
	// Unchanged derived fields keep their reference, as the kernel's do.
	const promptChanged =
		evaluation.answered && before.promptRequirement.kind !== 'none';
	const subject = recordedSubject(before, input.subjectId);
	return {
		now,
		previous: before,
		snapshot: {
			...before,
			activeUI: promptChanged ? 'none' : before.activeUI,
			effectivePermissions: sameFlags(
				evaluation.permissions,
				before.effectivePermissions
			)
				? before.effectivePermissions
				: (evaluation.permissions as ConsentSnapshot['effectivePermissions']),
			evaluatedAt: now,
			explicitChoice: { categories, version: 3 },
			nextDeadline: evaluation.nextDeadline,
			promptRequirement: promptChanged
				? { kind: 'none' }
				: before.promptRequirement,
			restrictions: sameReasons(evaluation.restrictions, before.restrictions)
				? before.restrictions
				: evaluation.restrictions,
			revision: before.revision + 1,
			subject,
		},
		subjectId: subject.subjectId,
	};
};

/**
 * What a first-layer accept-all or reject-all leaves, for a policies
 * session (contract 2), as the server computed it for the page
 * (`instantOutcomes`): the operation keys whose gates are open after it,
 * and the categories it decides.
 *
 * @internal
 */
export interface SessionTapOutcome {
	/** Operation keys open after the tap, `purpose:<category>` included. */
	readonly open: readonly string[];
	/** The optional categories the control grants (`true`) or refuses (`false`). */
	readonly decided: Readonly<Partial<Record<OptionalConsentCategory, boolean>>>;
}

/**
 * The first layer's accept and reject outcomes a server render leaves for
 * a policies session (`sessionTapsOf` in `@inth/sdk/session`). Only for a
 * choice first layer; an outcome is absent when the envelope has no
 * enabled control for it.
 *
 * @internal
 */
export interface SessionTaps {
	/** The policy hash the outcomes were computed for. */
	readonly policy: string;
	/** Canonical consent-choice purposes the server resolved these outcomes for. */
	readonly choicePurposes?: readonly AllConsentNames[];
	readonly accept?: SessionTapOutcome;
	readonly reject?: SessionTapOutcome;
}

/** The gate a session tap opens or closes. */
const TAP_OPEN = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([]),
});
const TAP_CLOSED = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([]),
});

/**
 * Whether `snapshot` is a policies session, owning its consent, whose
 * visitor still owes the first layer's choice and has none stored, before
 * the session is ready.
 */
const owesSessionChoice = (snapshot: ConsentSnapshot): boolean =>
	snapshot.contract === 2 &&
	snapshot.externalPermissions === undefined &&
	snapshot.firstLayer === 'choice' &&
	snapshot.explicitChoice === null &&
	(snapshot.session?.status ?? 'pending') === 'pending';

/**
 * The snapshot a policies session's first-layer accept or reject leaves,
 * before the engine loads: the gates the server's outcome opens, the
 * permissions they give, the categories the control decides as the
 * visitor's choice, and no surface. `null` when it does not apply: not a
 * policies session, consent an external source owns, a first layer that is
 * not a choice, a stored choice, or no outcome for the action.
 *
 * The engine's session records the same tap once it loads; until then this
 * is what the page reads.
 *
 * @param before - The snapshot the page renders from.
 * @param taps - The outcomes the server left with the page.
 * @param action - `accept` or `reject`.
 * @param actionAt - Epoch milliseconds of the tap.
 * @param now - The clock now.
 * @internal
 */
export const planSessionTap = function planSessionTap(
	before: ConsentSnapshot,
	taps: SessionTaps | undefined,
	action: 'accept' | 'reject',
	actionAt: number,
	now = Date.now()
): ConsentSnapshot | null {
	const outcome = taps?.[action];
	if (
		!outcome ||
		!owesSessionChoice(before) ||
		!Number.isSafeInteger(actionAt) ||
		actionAt < 0 ||
		actionAt > now
	) {
		return null;
	}
	const open = new Set(outcome.open);
	const gates = new Map<string, typeof TAP_OPEN | typeof TAP_CLOSED>();
	for (const key of [...(before.gates?.keys() ?? []), ...open]) {
		gates.set(key, open.has(key) ? TAP_OPEN : TAP_CLOSED);
	}
	const permissions: Record<string, boolean> = {};
	for (const category of Object.keys(before.effectivePermissions)) {
		permissions[category] =
			category === 'necessary' || open.has(`purpose:${category}`);
	}
	const categories: ExplicitChoice['categories'] = {};
	for (const [category, value] of Object.entries(outcome.decided)) {
		categories[category as OptionalConsentCategory] = Object.freeze({
			basis: Object.freeze({ fingerprint: taps.policy, kind: 'choice-v1' }),
			confirmedAt: actionAt,
			value: value === true,
		}) satisfies CategoryDecision;
	}
	return Object.freeze({
		...before,
		activeUI: 'none',
		effectivePermissions: sameFlags(permissions, before.effectivePermissions)
			? before.effectivePermissions
			: (Object.freeze(
					permissions
				) as unknown as ConsentSnapshot['effectivePermissions']),
		evaluatedAt: now,
		explicitChoice: Object.freeze({
			categories: Object.freeze(categories),
			version: 3,
		}),
		firstLayer: 'none',
		gates,
		nextDeadline: null,
		promptRequirement: Object.freeze({ kind: 'none' }),
		revision: before.revision + 1,
	} satisfies ConsentSnapshot);
};

/**
 * A session tap the page applied before its engine loaded, kept in
 * localStorage ({@link PENDING_TAP_KEY}) until the engine's session
 * records it.
 *
 * @internal
 */
export interface PendingSessionTap {
	action: 'accept' | 'reject';
	/** Epoch milliseconds of the tap. */
	at: number;
	/** The policy hash of the outcome it applied ({@link SessionTaps}). */
	policy: string;
	/** Canonical consent-choice purposes shown when the tap was made. */
	choicePurposes?: readonly AllConsentNames[];
}

/**
 * Keeps `tap` until the engine records it, so a reload before then still
 * applies it. Returns `false` when storage refused it.
 *
 * @internal
 */
export const storePendingSessionTap = function storePendingSessionTap(
	tap: PendingSessionTap
): boolean {
	try {
		const payload: Record<string, unknown> = {
			a: tap.action,
			p: tap.policy,
			t: tap.at,
		};
		if (tap.choicePurposes !== undefined) {
			payload.c = [...tap.choicePurposes];
		}
		window.localStorage.setItem(PENDING_TAP_KEY, JSON.stringify(payload));
		return true;
	} catch {
		return false;
	}
};

/**
 * The session tap a page applied before its engine loaded: `undefined`
 * when none is kept, `null` when what is kept cannot be read.
 *
 * @internal
 */
export const readPendingSessionTap = function readPendingSessionTap():
	| PendingSessionTap
	| null
	| undefined {
	let text: string | null;
	try {
		text = window.localStorage.getItem(PENDING_TAP_KEY);
	} catch {
		return undefined;
	}
	if (text === null) {
		return undefined;
	}
	try {
		const raw = JSON.parse(text) as {
			a?: unknown;
			c?: unknown;
			p?: unknown;
			t?: unknown;
		} | null;
		if (
			!raw ||
			(raw.a !== 'accept' && raw.a !== 'reject') ||
			typeof raw.p !== 'string' ||
			!Number.isSafeInteger(raw.t)
		) {
			return null;
		}
		if (
			raw.c !== undefined &&
			(!Array.isArray(raw.c) ||
				!raw.c.every((item) => typeof item === 'string'))
		) {
			return null;
		}
		const tap: PendingSessionTap = {
			action: raw.a,
			at: raw.t as number,
			policy: raw.p,
		};
		if (raw.c !== undefined) {
			tap.choicePurposes = raw.c as readonly AllConsentNames[];
		}
		return tap;
	} catch {
		return null;
	}
};

/** Drops the kept session tap. @internal */
export const clearPendingSessionTap = function clearPendingSessionTap(): void {
	try {
		window.localStorage.removeItem(PENDING_TAP_KEY);
	} catch {
		// Blocked storage kept nothing.
	}
};

/**
 * Whether setters queued for the engine leave the snapshot as a commit
 * reads it: only category registrations the snapshot already holds.
 *
 * @internal
 */
export const pendingIsInert = function pendingIsInert(handle: {
	readonly kernel: { getSnapshot: () => ConsentSnapshot };
	readonly pending: () => readonly { name: string; args: unknown[] }[];
}): boolean {
	const categories = handle.kernel.getSnapshot().consentCategories;
	return handle
		.pending()
		.every(
			({ args, name }) =>
				name === 'registerConsentCategories' &&
				Array.isArray(args[0]) &&
				(args[0] as string[]).every((category) =>
					categories?.includes(category as never)
				)
		);
};
