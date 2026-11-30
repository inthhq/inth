/**
 * Contract-1 APIs over the contract-2 session (impl/sdk.md §4.5): the
 * category shapes they take, mapped onto envelope controls and session
 * commands, and the session's answer mapped back onto `CommitResult`.
 */

import { isProduction } from '../native/create-consent-client';
import type {
	CommitFailureReason,
	CommitResult,
	PressResult,
	SessionPressFailureReason,
} from '../protocol/commit-payload.model';
import type { EnvelopeControl } from '../protocol/consent-snapshot.model';
import type {
	AllConsentNames,
	OptionalConsentCategory,
} from '../protocol/consent-vocabulary.model';
import type { ConsentSession } from './types';

const FAILURES: Readonly<
	Record<SessionPressFailureReason, CommitFailureReason>
> = {
	locked: 'invalid-intent',
	'needs-guardian': 'invalid-intent',
	'needs-person': 'invalid-intent',
	'needs-self': 'invalid-intent',
	'not-in-envelope': 'invalid-intent',
	'policy-pending': 'policy-pending',
	'signal-active': 'invalid-intent',
	'stale-view': 'concurrent-change',
	'step-expired': 'concurrent-change',
};

/**
 * The session's answer as the contract-1 result. A refusal keeps the
 * session's own reason in `detail`.
 *
 * @param session - The session that answered.
 * @param result - Its answer.
 * @param confirmed - The categories the call decided.
 * @returns The contract-1 shaped result.
 */
export const toCommitResult = function toCommitResult(
	session: ConsentSession,
	result: PressResult,
	confirmed: readonly OptionalConsentCategory[]
): CommitResult {
	if (!result.ok) {
		return {
			confirmed: [],
			detail: result.reason,
			ok: false,
			queued: false,
			reason: FAILURES[result.reason],
			revision: null,
			subjectId: session.subjectId,
		};
	}
	return {
		confirmed: [...confirmed],
		ok: true,
		queued: result.acts.some((act) => act.effective === 'pending'),
		revision: null,
		subjectId: session.subjectId,
	};
};

/** The purpose switches the envelope offers, in envelope order. */
export const purposeSwitches = function purposeSwitches(
	session: ConsentSession
): readonly EnvelopeControl[] {
	return (
		session.envelope?.controls.filter(
			(control) => control.kind === 'purpose-switch'
		) ?? []
	);
};

/** The purpose a purpose switch decides. */
export const purposeOf = (control: EnvelopeControl): AllConsentNames | null =>
	control.purposes?.[0] ?? null;

/** The categories a set of purpose switches decides, `necessary` left out. */
export const optionalPurposes = function optionalPurposes(
	controls: readonly EnvelopeControl[]
): OptionalConsentCategory[] {
	return controls
		.map(purposeOf)
		.filter(
			(purpose): purpose is OptionalConsentCategory =>
				purpose !== null && purpose !== 'necessary'
		);
};

const warned = new Set<string>();

/**
 * Say once, in development, that a contract-1 API runs over the session.
 *
 * @param name - The legacy API.
 * @param replacement - What to use instead.
 */
export const warnDeprecated = function warnDeprecated(
	name: string,
	replacement: string
): void {
	if (isProduction() || warned.has(name)) {
		return;
	}
	warned.add(name);
	console.warn(
		`Inth: ${name} is deprecated under contract 2 and now maps to session commands. Use ${replacement} instead.`
	);
};
