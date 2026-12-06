/**
 * The contract-2 snapshot (impl/sdk.md §3.2): the session's policy, view
 * and gates, plus the contract-1 fields derived from them for one major.
 * `effectivePermissions[p]` is the gate of `purpose:p`, so every consumer
 * of permissions reads the session's gates.
 *
 * Imports none of the rule evaluator. `policyRule` and `resolution` are
 * what a site that draws its own UI reads, so a ready session fills them
 * from its policy and the first layer it offers ({@link matchedPolicyOf}).
 * Until then they keep the pending boot snapshot's stubs, and
 * `evaluationPolicy` always does: it has no contract-2 meaning.
 *
 * Who reads `resolution` and `policyRule` on the policies session. Check
 * each before changing what the fill puts there; they saw the stubs until
 * the fill:
 * - `modules/script-loader/loader.ts` and `modules/iframe-blocker/index.ts`
 *   compare `policyRule.scope` and `scopeMode` by identity to tell a
 *   consent change, so the filled rule is built once per policy.
 * - `modules/script-loader/script-eligibility.model.ts`,
 *   `modules/network-blocker/blocker.ts` and `derive-surface.ts` read
 *   `resolution.status === 'failed'`, which the fill never sets.
 * - `modules/has.ts` reads `resolution.status` for the IAB authority.
 * - `surface-actions/rules.ts` (`hasConsentUI`), `surface-actions/opt-out.ts`
 *   and `surface-actions/opt-out-reload.ts` read `status`, `prompt`,
 *   `rights` and `model`.
 * Framework packages and helpers a UI calls read them too (the browser
 * client's action footer and copy, React's prompt surface and deferred
 * shell, Svelte's IAB prompt and panel, the experiment assignment key).
 */

import type { Control, FirstLayer } from '@inth/policies/envelope';
import type { OperationKey, Purpose } from '@inth/policies/types';
import {
	OPTIONAL_PURPOSES,
	PURPOSES,
	syntheticKey,
} from '@inth/policies/vocabulary';
import type { V3InitOutput } from '@inth/sdk-schema/v3';

import type {
	ConsentSnapshot,
	ConsentState,
	FirstPaintPayload,
	KernelActiveUI,
	KernelPrivacySignals,
	KernelVendorsState,
	SignalObservations,
	VendorChoice,
} from '../consent-kernel.model';
import type {
	CategoryDecision,
	ChoiceBasis,
	ExplicitChoice,
	NoticeDismissal,
	OptionalConsentCategory,
	PromptRequirement,
	RestrictionReason,
} from '../consent-record/types';
import type { HasCondition } from '../libs/has';
import { pendingBootSnapshot } from '../runtime/pending-snapshot';
import { toClientPolicy } from '../session/client-policy.model';
import type { ClientPolicy } from '../session/client-policy.model';
import { resolveSessionLocation } from '../session/client-state';
import { externalPurposeGates } from '../session/external';
import {
	firstPaintGates,
	firstPaintPolicy,
} from '../session/first-paint-surface';
import type { ConsentSession, SessionGateResult } from '../session/session';
import type { SessionView } from '../session/view';
import type {
	SessionTapOutcome,
	SessionTaps,
} from '../surface-actions/instant-commit';

/** A contract-2 kernel's snapshot, with the session's types in full. */
export interface SessionSnapshot extends Omit<
	ConsentSnapshot,
	| 'codeServices'
	| 'contract'
	| 'firstLayer'
	| 'gates'
	| 'policy'
	| 'registration'
	| 'session'
	| 'signals'
	| 'wording'
> {
	readonly contract: 2;
	readonly policy: Readonly<ClientPolicy> | null;
	readonly session: Readonly<SessionView> | null;
	readonly firstLayer: FirstLayer;
	readonly gates: ReadonlyMap<OperationKey, SessionGateResult>;
	readonly signals: Readonly<SignalObservations>;
	readonly wording: Readonly<V3InitOutput['wording']> | null;
	readonly registration: 'known' | 'unknown' | 'none' | null;
	readonly codeServices: Readonly<Record<string, HasCondition<Purpose>>> | null;
}

/** What the kernel holds next to the session. */
export interface SessionSnapshotInput {
	/** `null` until `init()` creates the session. */
	session: ConsentSession | null;
	/** The view the session last published. */
	view: SessionView | null;
	codeServices: Readonly<Record<string, HasCondition<Purpose>>> | null;
	/** Services the visitor switched off on this device; see `ConsentSnapshot.refusedServices`. */
	refusedServices?: readonly string[] | null;
	/** Code-declared vendors (`options.vendors` and script/rule owners). */
	vendors?: KernelVendorsState | null;
	/** Device-local vendor refusal summary derived from `refusedServices`. */
	vendorChoice?: Readonly<VendorChoice> | null;
	privacySignals: KernelPrivacySignals;
	/** A surface an adapter opened; `undefined` derives it from the first layer. */
	activeUI: KernelActiveUI | undefined;
	/** External CMP permissions when an external source owns consent. */
	externalPermissions?: Readonly<ConsentState>;
	/** Server-resolved first paint, held until the browser session is ready. */
	firstPaint?: FirstPaintPayload;
	/** Whether the session has a backend or offline policy to load. */
	hasPolicyBackend?: boolean;
	now: number;
}

type Patch = {
	-readonly [Key in keyof ConsentSnapshot]?: ConsentSnapshot[Key];
};

const NO_GATES: ReadonlyMap<OperationKey, SessionGateResult> = Object.freeze(
	new Map()
);

const PROMPT_NONE: PromptRequirement = Object.freeze({ kind: 'none' });
const PROMPT_NOTICE: PromptRequirement = Object.freeze({
	kind: 'notice',
	reason: 'missing',
});
const PROMPT_CHOICE: PromptRequirement = Object.freeze({
	kind: 'choice',
	reason: 'missing',
});
const PROMPTS: Readonly<Record<FirstLayer, PromptRequirement>> = {
	choice: PROMPT_CHOICE,
	none: PROMPT_NONE,
	notice: PROMPT_NOTICE,
};

const restrictionOf = function restrictionOf(
	reason: SessionGateResult['reasons'][number]
): RestrictionReason | null {
	switch (reason.kind) {
		case 'signal-active': {
			return 'gpc';
		}
		case 'right-exercised':
		case 'objected':
		case 'migrated-denial':
		case 'prohibited': {
			return 'explicit-denial';
		}
		default: {
			return null;
		}
	}
};

const permissionsOf = function permissionsOf(
	gates: ReadonlyMap<OperationKey, SessionGateResult>
): ConsentState {
	const permissions = {} as Record<Purpose, boolean>;
	for (const purpose of PURPOSES) {
		const gate = gates.get(syntheticKey(purpose));
		permissions[purpose] =
			gate === undefined ? purpose === 'necessary' : gate.open === true;
	}
	return permissions;
};

const restrictionsOf = function restrictionsOf(
	gates: ReadonlyMap<OperationKey, SessionGateResult>
): ConsentSnapshot['restrictions'] {
	const restrictions: Partial<
		Record<OptionalConsentCategory, readonly RestrictionReason[]>
	> = {};
	for (const purpose of PURPOSES) {
		if (purpose === 'necessary') {
			continue;
		}
		const reasons = [
			...new Set(
				(gates.get(syntheticKey(purpose))?.reasons ?? [])
					.map(restrictionOf)
					.filter((reason) => reason !== null)
			),
		].sort();
		if (reasons.length > 0) {
			restrictions[purpose] = Object.freeze(reasons);
		}
	}
	return restrictions;
};

/** The earliest `nextChangeAt` over all gates, in epoch ms. */
const nextDeadlineOf = function nextDeadlineOf(
	gates: ReadonlyMap<OperationKey, SessionGateResult>
): number | null {
	let next: number | null = null;
	for (const gate of gates.values()) {
		const at =
			gate.nextChangeAt === null ? Number.NaN : Date.parse(gate.nextChangeAt);
		if (Number.isFinite(at) && (next === null || at < next)) {
			next = at;
		}
	}
	return next;
};

const sameRecord = function sameRecord(
	a: Readonly<Record<string, unknown>>,
	b: Readonly<Record<string, unknown>>
): boolean {
	const keys = Object.keys(a);
	return (
		keys.length === Object.keys(b).length &&
		keys.every((key) => {
			const left = a[key];
			const right = b[key];
			return Array.isArray(left) && Array.isArray(right)
				? left.length === right.length && left.every((v, i) => v === right[i])
				: left === right;
		})
	);
};

/** `fresh` when it differs from `previous`, else `previous`, so `===` holds. */
const stable = function stable<Value extends object>(
	previous: Value | null | undefined,
	fresh: Value
): Value {
	return previous !== null &&
		previous !== undefined &&
		sameRecord(
			previous as Readonly<Record<string, unknown>>,
			fresh as Readonly<Record<string, unknown>>
		)
		? previous
		: Object.freeze(fresh);
};

const sessionViewOf = function sessionViewOf(
	input: SessionSnapshotInput,
	firstLayer: FirstLayer
): SessionView | null {
	const { session } = input;
	if (session === null) {
		return null;
	}
	const choicePurposes = session.gateInput?.input.choicePurposes;
	const view: { -readonly [Key in keyof SessionView]: SessionView[Key] } = {
		contract: session.contract,
		firstLayer,
		held: input.view?.held ?? false,
		pending: input.view?.pending ?? 0,
		policy: session.view?.hashes.policy ?? null,
		revision: input.view?.revision ?? 'root',
		status: session.status,
	};
	if (choicePurposes !== undefined) {
		view.choicePurposes = choicePurposes;
	}
	return view;
};

const subjectOf = function subjectOf(
	current: ConsentSnapshot['subject'],
	subjectId: string | undefined
): ConsentSnapshot['subject'] {
	if (!subjectId || current?.subjectId === subjectId) {
		return current;
	}
	return Object.freeze({ ...current, subjectId });
};

const activeUIOf = (
	activeUI: KernelActiveUI | undefined,
	firstLayer: FirstLayer,
	experimentPending: boolean,
	external: boolean
): KernelActiveUI => {
	if (external) {
		return 'none';
	}
	if (activeUI !== undefined) {
		return activeUI;
	}
	return experimentPending || firstLayer === 'none' ? 'none' : 'banner';
};

const resolveSessionGates = (
	input: SessionSnapshotInput
): ReadonlyMap<OperationKey, SessionGateResult> => {
	if (input.session !== null && input.session.status !== 'pending') {
		return input.session.gates;
	}
	if (input.externalPermissions !== undefined && !input.hasPolicyBackend) {
		return externalPurposeGates(input.externalPermissions);
	}
	if (
		input.firstPaint !== undefined &&
		input.externalPermissions === undefined
	) {
		return firstPaintGates(input.firstPaint);
	}
	if (input.session !== null) {
		return input.session.gates;
	}
	return NO_GATES;
};

const OPTIONAL_PURPOSE_SET: ReadonlySet<string> = new Set(OPTIONAL_PURPOSES);

const isOptionalCategory = (value: string): value is OptionalConsentCategory =>
	OPTIONAL_PURPOSE_SET.has(value);

const parseInstantMs = (value: string | undefined): number | null => {
	if (!value) {
		return null;
	}
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
};

const revisionSeq = (
	revision: string | undefined,
	fallback: number
): number => {
	if (revision?.startsWith('r')) {
		const digits = revision.slice(1);
		if (/^\d+$/u.test(digits)) {
			return Number(digits);
		}
	}
	return fallback;
};

const directCategoryOf = (
	target: OperationKey
): OptionalConsentCategory | null => {
	if (!target.startsWith('purpose:')) {
		return null;
	}
	const purpose = target.slice('purpose:'.length);
	return isOptionalCategory(purpose) ? purpose : null;
};

const decisionBasis = (legacy: boolean, fingerprint: string): ChoiceBasis =>
	legacy
		? Object.freeze({ kind: 'legacy-v2' as const })
		: Object.freeze({ fingerprint, kind: 'choice-v1' as const });

interface CategoryCandidate {
	value: boolean;
	at: number;
	seq: number;
	legacy: boolean;
}

interface RightCandidate {
	at: number;
	seq: number;
}

interface OpGrantCandidate {
	at: number;
	allLegacy: boolean;
}

interface CategoryEvidence {
	direct: CategoryCandidate | null;
	activeRight: RightCandidate | null;
	opGrant: OpGrantCandidate | null;
	opDenialAt: number | null;
	liftedSignal: RightCandidate | null;
}

const isNewer = (
	seq: number,
	at: number,
	prev: { seq: number; at: number } | null
): boolean =>
	prev === null || seq > prev.seq || (seq === prev.seq && at > prev.at);

const emptyEvidence = (): Record<OptionalConsentCategory, CategoryEvidence> => {
	const map = {} as Record<OptionalConsentCategory, CategoryEvidence>;
	for (const category of OPTIONAL_PURPOSES) {
		map[category] = {
			activeRight: null,
			direct: null,
			liftedSignal: null,
			opDenialAt: null,
			opGrant: null,
		};
	}
	return map;
};

const operationPurposeMap = (
	policy: ClientPolicy | null
): Map<OperationKey, readonly OptionalConsentCategory[]> => {
	const map = new Map<OperationKey, readonly OptionalConsentCategory[]>();
	for (const op of policy?.operations ?? []) {
		const optional = op.purposes.filter(isOptionalCategory);
		if (optional.length > 0) {
			map.set(op.key, optional);
		}
	}
	return map;
};

const rightPurposeMap = (
	policy: ClientPolicy | null
): Map<string, readonly OptionalConsentCategory[]> => {
	const map = new Map<string, readonly OptionalConsentCategory[]>();
	for (const right of policy?.rights ?? []) {
		const optional = [
			...new Set(
				right.targets.map((target) => target.purpose).filter(isOptionalCategory)
			),
		];
		if (optional.length > 0) {
			map.set(right.id, optional);
		}
	}
	return map;
};

const resolveCategoryDecision = (
	evidence: CategoryEvidence,
	policyHash: string
): CategoryDecision | null => {
	if (evidence.activeRight !== null) {
		const { activeRight, direct } = evidence;
		if (
			direct !== null &&
			!direct.value &&
			isNewer(direct.seq, direct.at, activeRight)
		) {
			return Object.freeze({
				basis: decisionBasis(false, policyHash),
				confirmedAt: direct.at,
				value: false,
			});
		}
		return Object.freeze({
			basis: decisionBasis(false, policyHash),
			confirmedAt: activeRight.at,
			value: false,
		});
	}
	if (evidence.direct !== null) {
		return Object.freeze({
			basis: decisionBasis(evidence.direct.legacy, policyHash),
			confirmedAt: evidence.direct.at,
			value: evidence.direct.value,
		});
	}
	if (evidence.opGrant !== null) {
		return Object.freeze({
			basis: decisionBasis(evidence.opGrant.allLegacy, policyHash),
			confirmedAt: evidence.opGrant.at,
			value: true,
		});
	}
	if (evidence.opDenialAt !== null) {
		return Object.freeze({
			basis: decisionBasis(false, policyHash),
			confirmedAt: evidence.opDenialAt,
			value: false,
		});
	}
	if (evidence.liftedSignal !== null) {
		return Object.freeze({
			basis: decisionBasis(false, policyHash),
			confirmedAt: evidence.liftedSignal.at,
			value: true,
		});
	}
	return null;
};

const recordDirectDecision = (
	slot: CategoryEvidence,
	candidate: CategoryCandidate
): void => {
	if (isNewer(candidate.seq, candidate.at, slot.direct)) {
		slot.direct = candidate;
	}
};

const targetCategoriesFor = (
	target: OperationKey,
	purpose: Purpose | undefined,
	opPurposes: Map<OperationKey, readonly OptionalConsentCategory[]>
): readonly OptionalConsentCategory[] =>
	purpose !== undefined && isOptionalCategory(purpose)
		? [purpose]
		: (opPurposes.get(target) ?? []);

const collectGrantEvidence = (
	grants: ConsentSession['state']['grants'],
	evidence: Record<OptionalConsentCategory, CategoryEvidence>,
	opPurposes: Map<OperationKey, readonly OptionalConsentCategory[]>
): void => {
	for (const grant of grants) {
		const at = parseInstantMs(grant.at);
		if (at === null) {
			continue;
		}
		const legacy = grant.legacy === true;
		const direct = directCategoryOf(grant.target);
		if (direct !== null) {
			recordDirectDecision(evidence[direct], {
				at,
				legacy,
				seq: grant.seq,
				value: true,
			});
			continue;
		}
		for (const category of targetCategoriesFor(
			grant.target,
			grant.purpose,
			opPurposes
		)) {
			const slot = evidence[category];
			slot.opGrant =
				slot.opGrant === null
					? { allLegacy: legacy, at }
					: {
							allLegacy: slot.opGrant.allLegacy && legacy,
							at: Math.max(slot.opGrant.at, at),
						};
		}
	}
};

const collectRefusalEvidence = (
	refusals: ConsentSession['state']['refusals'],
	evidence: Record<OptionalConsentCategory, CategoryEvidence>,
	opPurposes: Map<OperationKey, readonly OptionalConsentCategory[]>
): void => {
	for (const refusal of refusals) {
		const at = parseInstantMs(refusal.at);
		if (at === null) {
			continue;
		}
		const direct = directCategoryOf(refusal.target);
		if (direct !== null) {
			recordDirectDecision(evidence[direct], {
				at,
				legacy: false,
				seq: refusal.seq,
				value: false,
			});
			continue;
		}
		for (const category of targetCategoriesFor(
			refusal.target,
			refusal.purpose,
			opPurposes
		)) {
			const slot = evidence[category];
			slot.opDenialAt =
				slot.opDenialAt === null ? at : Math.max(slot.opDenialAt, at);
		}
	}
};

const collectObjectionEvidence = (
	objections: ConsentSession['state']['objections'],
	evidence: Record<OptionalConsentCategory, CategoryEvidence>,
	opPurposes: Map<OperationKey, readonly OptionalConsentCategory[]>
): void => {
	for (const objection of objections) {
		const at = parseInstantMs(objection.at);
		if (at === null) {
			continue;
		}
		const direct = directCategoryOf(objection.operation);
		if (direct !== null) {
			recordDirectDecision(evidence[direct], {
				at,
				legacy: false,
				seq: objection.seq,
				value: false,
			});
			continue;
		}
		for (const category of opPurposes.get(objection.operation) ?? []) {
			const slot = evidence[category];
			slot.opDenialAt =
				slot.opDenialAt === null ? at : Math.max(slot.opDenialAt, at);
		}
	}
};

const collectRightEvidence = (
	rights: ConsentSession['state']['rights'],
	evidence: Record<OptionalConsentCategory, CategoryEvidence>,
	rightPurposes: Map<string, readonly OptionalConsentCategory[]>
): void => {
	for (const right of rights) {
		const at = parseInstantMs(right.at);
		if (at === null) {
			continue;
		}
		for (const category of rightPurposes.get(right.right) ?? []) {
			const slot = evidence[category];
			if (isNewer(right.seq, at, slot.activeRight)) {
				slot.activeRight = { at, seq: right.seq };
			}
		}
	}
};

const collectSignalEvidence = (
	signals: ConsentSession['state']['signals'],
	evidence: Record<OptionalConsentCategory, CategoryEvidence>,
	rightPurposes: Map<string, readonly OptionalConsentCategory[]>
): void => {
	for (const signal of signals) {
		if (signal.optedBackInAt === undefined) {
			continue;
		}
		const at = parseInstantMs(signal.optedBackInAt);
		if (at === null) {
			continue;
		}
		const seq = revisionSeq(signal.optedBackInRevision, signal.seq);
		for (const category of rightPurposes.get(signal.right) ?? []) {
			const slot = evidence[category];
			if (isNewer(seq, at, slot.liftedSignal)) {
				slot.liftedSignal = { at, seq };
			}
		}
	}
};

const collectChoiceEvidence = (
	session: ConsentSession
): Record<OptionalConsentCategory, CategoryEvidence> => {
	const { policy, state } = session;
	const evidence = emptyEvidence();
	const opPurposes = operationPurposeMap(policy);
	const rightPurposes = rightPurposeMap(policy);
	collectGrantEvidence(state.grants, evidence, opPurposes);
	collectRefusalEvidence(state.refusals, evidence, opPurposes);
	collectObjectionEvidence(state.objections, evidence, opPurposes);
	collectRightEvidence(state.rights, evidence, rightPurposes);
	collectSignalEvidence(state.signals, evidence, rightPurposes);
	return evidence;
};

const explicitChoiceOf = function explicitChoiceOf(
	session: ConsentSession | null,
	external: boolean
): Readonly<ExplicitChoice> | null {
	if (session?.state === undefined || external) {
		return null;
	}
	const { state } = session;
	const hasVisitorAct =
		state.grants.length > 0 ||
		state.refusals.length > 0 ||
		state.objections.length > 0 ||
		state.rights.length > 0 ||
		// A lifted opt-out is not counted: the server keeps no record of the
		// lift, so it would be a choice here and none after the next sync.
		state.cleared.refusals.length > 0 ||
		state.cleared.objections.length > 0 ||
		state.signals.some((signal) => signal.optedBackInAt !== undefined);
	if (!hasVisitorAct) {
		return null;
	}
	const policyHash = session.policy?.hash ?? session.view?.hashes.policy ?? '';
	const evidence = collectChoiceEvidence(session);
	const categories: Partial<Record<OptionalConsentCategory, CategoryDecision>> =
		{};
	for (const category of OPTIONAL_PURPOSES) {
		const decision = resolveCategoryDecision(evidence[category], policyHash);
		if (decision !== null) {
			categories[category] = decision;
		}
	}
	return Object.freeze({
		categories: Object.freeze(categories),
		version: 3 as const,
	});
};

const noticeDismissalOf = function noticeDismissalOf(
	session: ConsentSession | null,
	external: boolean
): Readonly<NoticeDismissal> | null {
	if (session?.state === undefined || external) {
		return null;
	}
	let bestAt: number | null = null;
	let bestFingerprint = '';
	for (const ack of session.state.acknowledgements) {
		const at = parseInstantMs(ack.at);
		if (at !== null && (bestAt === null || at >= bestAt)) {
			bestAt = at;
			bestFingerprint = ack.version;
		}
	}
	if (bestAt === null) {
		return null;
	}
	return Object.freeze({
		dismissedAt: bestAt,
		fingerprint: bestFingerprint,
		version: 1 as const,
	});
};

const sameChoiceBasis = (a: ChoiceBasis, b: ChoiceBasis): boolean => {
	if (a.kind !== b.kind) {
		return false;
	}
	if (a.kind === 'choice-v1' && b.kind === 'choice-v1') {
		return a.fingerprint === b.fingerprint;
	}
	if (a.kind === 'legacy-v2' && b.kind === 'legacy-v2') {
		return a.materialFingerprint === b.materialFingerprint;
	}
	return false;
};

const sameCategoryDecision = (
	a: CategoryDecision | undefined,
	b: CategoryDecision | undefined
): boolean =>
	a === b ||
	(a !== undefined &&
		b !== undefined &&
		a.value === b.value &&
		a.confirmedAt === b.confirmedAt &&
		a.expiresAt === b.expiresAt &&
		sameChoiceBasis(a.basis, b.basis));

const sameExplicitChoice = (
	a: Readonly<ExplicitChoice> | null,
	b: Readonly<ExplicitChoice> | null
): boolean => {
	if (a === b) {
		return true;
	}
	if (a === null || b === null || a.version !== b.version) {
		return false;
	}
	const aKeys = Object.keys(a.categories) as OptionalConsentCategory[];
	const bKeys = Object.keys(b.categories) as OptionalConsentCategory[];
	return (
		aKeys.length === bKeys.length &&
		aKeys.every((key) =>
			sameCategoryDecision(a.categories[key], b.categories[key])
		)
	);
};

const stableExplicitChoice = (
	previous: Readonly<ExplicitChoice> | null,
	fresh: Readonly<ExplicitChoice> | null
): Readonly<ExplicitChoice> | null =>
	sameExplicitChoice(previous, fresh) ? previous : fresh;

const sameNoticeDismissal = (
	a: Readonly<NoticeDismissal> | null,
	b: Readonly<NoticeDismissal> | null
): boolean =>
	a === b ||
	(a !== null &&
		b !== null &&
		a.version === b.version &&
		a.dismissedAt === b.dismissedAt &&
		a.fingerprint === b.fingerprint);

const stableNoticeDismissal = (
	previous: Readonly<NoticeDismissal> | null,
	fresh: Readonly<NoticeDismissal> | null
): Readonly<NoticeDismissal> | null =>
	sameNoticeDismissal(previous, fresh) ? previous : fresh;

type PolicyRule = ConsentSnapshot['policyRule'];
type PromptAction = PolicyRule['actions']['allowed'][number];
type MatchedResolution = Extract<
	ConsentSnapshot['resolution'],
	{ status: 'matched' }
>;

/** The first-layer controls a prompt action stands for. */
const PROMPT_ACTIONS: Partial<Record<Control['kind'], PromptAction>> = {
	'accept-all': 'accept',
	acknowledge: 'dismiss',
	'reject-all': 'reject',
	'settings-link': 'customize',
};

/** Requirements the visitor decides: asked first, or on until switched off. */
const VISITOR_DECIDES: ReadonlySet<string> = new Set([
	'consent',
	'can-object',
	'opt-out',
]);

let bootFields: Pick<ConsentSnapshot, 'policyRule' | 'resolution'> | undefined;

/** The stubs a snapshot holds before its session is ready. */
const bootFieldsOf = (): Pick<ConsentSnapshot, 'policyRule' | 'resolution'> => {
	bootFields ??= pendingBootSnapshot({});
	return bootFields;
};

/** Built resolutions per policy, so an unchanged one stays `===`. */
const matchedPolicies = new WeakMap<
	ClientPolicy,
	Map<string, MatchedResolution>
>();

const sortedCategories = (
	values: Iterable<string>
): OptionalConsentCategory[] =>
	[...new Set(values)].filter(isOptionalCategory).sort();

const modelOf = function modelOf(policy: ClientPolicy): PolicyRule['model'] {
	if (policy.adapters?.some((adapter) => adapter.kind === 'iab-tcf')) {
		return 'iab';
	}
	const requirements = new Set(
		(policy.constraints ?? []).map((c) => c.requirement)
	);
	// A policy that asks first for anything is ask-first: the stricter reading.
	if (requirements.has('consent')) {
		return 'opt-in';
	}
	return requirements.has('opt-out') ||
		requirements.has('can-object') ||
		(policy.rights ?? []).length > 0
		? 'opt-out'
		: 'none';
};

/** How specific the place the policy was resolved for is. */
const matchedByOf = (
	territory: string | null | undefined
): MatchedResolution['matchedBy'] => {
	if (!territory) {
		return 'default';
	}
	return territory.includes('-') ? 'region' : 'country';
};

/**
 * `resolution` and its `policy` (the snapshot's `policyRule`) for a ready
 * session: what the session's policy and first layer say, in the shape a
 * site that draws its own UI reads.
 *
 * - `prompt`: the first layer the session shows this visitor now.
 * - `actions`: the first layer's buttons. Required and equally weighted
 *   as the session's envelope marks them.
 * - `scope`: the optional purposes the visitor decides under this policy.
 *   The rest are not asked about, so `scopeMode` is `permissive`.
 * - `rights`: `opt-out` when the policy has a right to exercise;
 *   `disclosure` and `preferences` when there is anything to decide.
 * - `privacySignals.gpc.denyCategories`: what the rights a GPC signal is
 *   bound to hold back.
 *
 * No policies equivalent, so not derived: `validity` and `proof` keep the
 * boot stub's values, `copyRevision` is `null`, `surface` and `i18n` are
 * absent, and the choice and notice fingerprints are empty.
 */
/**
 * {@link matchedPolicyOf} from its parts: the policy, the envelope's
 * controls and the `/init` answer's `resolution`. A server's first paint
 * carries all three, so the snapshot a deferred root reads before its
 * engine loads fills them the same way ({@link firstPaintBootSnapshot}).
 */
const matchedResolutionOf = function matchedResolutionOf(
	policy: ClientPolicy,
	controls: readonly Control[],
	resolution: unknown,
	firstLayer: FirstLayer
): MatchedResolution {
	const first = controls.filter(
		(control) =>
			control.layer === 'first' && PROMPT_ACTIONS[control.kind] !== undefined
	);
	// A transport of a site's own may answer init without a `resolution`.
	const territory = (
		resolution as { place?: { territory?: string | null } } | undefined
	)?.place?.territory;
	const key = [
		firstLayer,
		territory ?? '',
		...first.map(
			(control) => `${control.kind}:${control.required}:${control.weight ?? ''}`
		),
	].join('|');
	const built = matchedPolicies.get(policy) ?? new Map();
	matchedPolicies.set(policy, built);
	const known = built.get(key);
	if (known) {
		return known;
	}
	const actionOf = (control: Control): PromptAction =>
		PROMPT_ACTIONS[control.kind] as PromptAction;
	const equal = first
		.filter((control) => control.weight === 'equal')
		.map(actionOf)
		.sort();
	// A transport of a site's own may answer with a policy that leaves
	// lists out. A snapshot is built on every change and must not throw.
	const policyRights = policy.rights ?? [];
	const scope = sortedCategories(
		(policy.constraints ?? [])
			.filter((c) => VISITOR_DECIDES.has(c.requirement))
			.map((c) => c.purpose)
	);
	const rights: PolicyRule['rights'] =
		scope.length > 0 ? ['disclosure', 'preferences'] : [];
	if (policyRights.length > 0) {
		rights.unshift('opt-out');
		rights.sort();
	}
	const signalRights = new Set(
		(policy.signals ?? []).map((binding) => binding.right)
	);
	const boot = bootFieldsOf().policyRule;
	const rule: PolicyRule = {
		actions: {
			allowed: [...new Set(first.map(actionOf))].sort(),
			equivalent: equal.length > 1 ? [equal] : [],
			required: [
				...new Set(first.filter((c) => c.required).map(actionOf)),
			].sort(),
		},
		copyRevision: null,
		id: policy.hash ?? '',
		model: modelOf(policy),
		preselectedCategories: sortedCategories(policy.preselected ?? []),
		privacySignals: {
			gpc: {
				denyCategories: sortedCategories(
					policyRights
						.filter((right) => signalRights.has(right.id))
						.flatMap((right) =>
							(right.targets ?? []).map((target) => target.purpose)
						)
				),
			},
		},
		prompt: firstLayer,
		proof: boot.proof,
		rights,
		scope,
		scopeMode: 'permissive',
		validity: boot.validity,
	};
	const matched: MatchedResolution = Object.freeze({
		fingerprints: { choice: '', notice: '', policy: policy.hash ?? '' },
		matchedBy: matchedByOf(territory),
		policy: Object.freeze(rule),
		policyId: policy.hash ?? '',
		status: 'matched',
	});
	built.set(key, matched);
	return matched;
};

const nextLocationOf = function nextLocationOf(
	external: boolean,
	view: ConsentSession['view'],
	status: ConsentSession['status'],
	current: ConsentSnapshot['location']
): ConsentSnapshot['location'] {
	if (external) {
		return null;
	}
	if (view === null) {
		return status === 'pending' ? current : null;
	}
	const territory = (
		view.resolution as { place?: { territory?: string | null } } | undefined
	)?.place?.territory;
	return resolveSessionLocation(territory);
};

const matchedPolicyOf = (
	session: ConsentSession,
	policy: ClientPolicy,
	firstLayer: FirstLayer
): MatchedResolution =>
	matchedResolutionOf(
		policy,
		session.envelope?.controls ?? [],
		session.view?.resolution,
		firstLayer
	);

/**
 * The next contract-2 snapshot. Fields whose value did not change keep
 * their reference, so `===` stays a valid change check.
 */
// oxlint-disable-next-line complexity -- Maps every session snapshot field in one place.
export const nextSessionSnapshot = function nextSessionSnapshot(
	current: ConsentSnapshot,
	input: SessionSnapshotInput,
	patch: Patch = {}
): ConsentSnapshot {
	const { externalPermissions, firstPaint, session } = input;
	const external = externalPermissions !== undefined;
	const status = session?.status ?? 'pending';
	const usingFirstPaint =
		!external &&
		firstPaint !== undefined &&
		(session === null || status === 'pending');
	const gates = resolveSessionGates(input);
	let firstLayer: FirstLayer = 'none';
	if (!external) {
		if (status === 'ready' && session) {
			({ firstLayer } = session);
		} else if (usingFirstPaint) {
			({ firstLayer } = firstPaint);
		}
	}
	const view = session?.view ?? null;
	const resolvedLocation = nextLocationOf(
		external,
		view,
		status,
		current.location
	);
	const location =
		patch.location === undefined ? resolvedLocation : patch.location;
	const sessionView = sessionViewOf(input, firstLayer);
	const gpc = input.privacySignals.gpc.active;
	const experimentPending =
		patch.experimentPending ?? current.experimentPending;
	const policyPending =
		(external && !input.hasPolicyBackend) || usingFirstPaint
			? false
			: status === 'pending';
	// A ready session of its own says what the policy is. Any other state
	// reads as it did at boot, also after a ready session starts over.
	const matched =
		!external && status === 'ready' && session?.policy
			? matchedPolicyOf(session, session.policy, firstLayer)
			: null;
	const unmatched =
		current.resolution.status === 'matched' ? bootFieldsOf() : current;
	const next: ConsentSnapshot = {
		...current,
		...patch,
		activeUI: activeUIOf(
			input.activeUI,
			firstLayer,
			experimentPending,
			external
		),
		branding:
			patch.branding ??
			view?.branding ??
			(usingFirstPaint ? firstPaint.branding : undefined) ??
			current.branding,
		codeServices: input.codeServices,
		contract: 2,
		effectivePermissions: stable(
			current.effectivePermissions,
			permissionsOf(gates)
		),
		evaluatedAt: input.now,
		explicitChoice: stableExplicitChoice(
			current.explicitChoice,
			explicitChoiceOf(session, external)
		),
		externalPermissions,
		firstLayer,
		gates,
		iabVendorCheck: session?.iabVendorCheck ?? null,
		location,
		model: 'policies',
		nextDeadline: nextDeadlineOf(gates),
		noticeDismissal: stableNoticeDismissal(
			current.noticeDismissal,
			noticeDismissalOf(session, external)
		),
		policy:
			session?.policy ??
			(usingFirstPaint ? firstPaintPolicy(firstPaint) : null),
		policyPending,
		policyRule: matched?.policy ?? unmatched.policyRule,
		privacySignals: input.privacySignals,
		promptRequirement: PROMPTS[firstLayer],
		// Set on every build: a snapshot is patched over the last, and a
		// forgotten list must not stay behind.
		refusedServices: input.refusedServices ?? undefined,
		registration:
			view?.registration ??
			(usingFirstPaint ? (firstPaint.registration ?? null) : null),
		resolution: matched ?? unmatched.resolution,
		restrictions: stable(current.restrictions, restrictionsOf(gates)),
		revision: current.revision + 1,
		scriptRegistry:
			view?.scriptRegistry ??
			(usingFirstPaint ? (firstPaint.scriptRegistry ?? null) : null),
		session: sessionView && stable(current.session, sessionView),
		signals: stable(current.signals, { gpc }),
		subject: subjectOf(current.subject, session?.subjectId),
		surfaceShownAt: patch.surfaceShownAt ?? current.surfaceShownAt,
		unclaimed: view ? (view.unclaimed ?? null) : current.unclaimed,
		vendorChoice: input.vendorChoice ?? null,
		vendors: input.vendors ?? null,
		wording:
			view?.wording ??
			((usingFirstPaint
				? (firstPaint.surface?.view?.wording ??
					(firstPaint.init?.view as { wording?: unknown } | undefined)?.wording)
				: null) as ConsentSnapshot['wording']) ??
			null,
	};
	return Object.freeze(next);
};

/** Whether two snapshots differ in anything but `revision` and `evaluatedAt`. */
export const sessionSnapshotChanged = function sessionSnapshotChanged(
	current: ConsentSnapshot,
	next: ConsentSnapshot
): boolean {
	return (Object.keys(next) as (keyof ConsentSnapshot)[]).some(
		(key) =>
			key !== 'revision' && key !== 'evaluatedAt' && current[key] !== next[key]
	);
};

/**
 * The first layer's accept and reject outcomes from a server's first
 * paint (`instantOutcomes`), for a deferred root to apply a tap before its
 * engine loads (`planSessionTap`). `undefined` unless the first layer is a
 * choice and the first paint carries the envelope and its policy hash.
 *
 * @param firstPaint - The resolved first paint.
 * @internal
 */
const isIABFirstPaint = (firstPaint: FirstPaintPayload): boolean => {
	const initAdapters = (
		firstPaint.init?.view as
			| { policy?: { adapters?: readonly { kind: string }[] } }
			| undefined
	)?.policy?.adapters;
	if (initAdapters?.some((adapter) => adapter.kind === 'iab-tcf')) {
		return true;
	}
	const surfaceAdapters = (
		firstPaint.surface?.view as
			| { policy?: { adapters?: readonly { kind: string }[] } }
			| undefined
	)?.policy?.adapters;
	return (
		surfaceAdapters?.some((adapter) => adapter.kind === 'iab-tcf') ?? false
	);
};

const isCategoryOnlyFirstPaintPayload = (
	firstPaint: FirstPaintPayload
): boolean =>
	firstPaint.operations.every((key) => key.startsWith('purpose:')) &&
	!isIABFirstPaint(firstPaint);

export const sessionTapsOf = function sessionTapsOf(
	firstPaint: FirstPaintPayload
): SessionTaps | undefined {
	const policy =
		firstPaint.surface?.view?.policy.hash ??
		(firstPaint.init?.view as unknown as V3InitOutput | undefined)?.policy
			?.hash;
	const controls = (
		firstPaint.surface?.envelope as
			| { controls?: readonly Control[] }
			| undefined
	)?.controls;
	if (firstPaint.firstLayer !== 'choice' || !policy || !controls) {
		return undefined;
	}
	const outcome = (
		kind: 'accept-all' | 'reject-all'
	): SessionTapOutcome | undefined => {
		const control = controls.find(
			(c) => c.kind === kind && c.layer === 'first' && c.disabled !== true
		);
		const purposes =
			kind === 'accept-all'
				? control?.grants?.purposes
				: control?.refuses?.purposes;
		if (!control || !purposes) {
			return undefined;
		}
		const decided: Partial<Record<OptionalConsentCategory, boolean>> = {};
		for (const purpose of purposes) {
			if (isOptionalCategory(purpose)) {
				decided[purpose] = kind === 'accept-all';
			}
		}
		return { decided, open: [...firstPaint.instantOutcomes[kind]] };
	};
	const isCategoryOnly = isCategoryOnlyFirstPaintPayload(firstPaint);
	// When the server did not know the client's category scope on a
	// category-only policy, defer tap application to the live engine instead of
	// optimistically opening all 5 purposes before client scope verification.
	if (isCategoryOnly && firstPaint.choicePurposes === undefined) {
		return undefined;
	}
	const taps: { -readonly [Key in keyof SessionTaps]: SessionTaps[Key] } = {
		policy,
	};
	if (isCategoryOnly) {
		taps.choicePurposes = firstPaint.choicePurposes;
	}
	const accept = outcome('accept-all');
	const reject = outcome('reject-all');
	if (accept) {
		taps.accept = accept;
	}
	if (reject) {
		taps.reject = reject;
	}
	return taps.accept || taps.reject ? taps : undefined;
};

/**
 * The snapshot a deferred root reads before its engine loads, from the
 * first paint the server resolved: `current` as the session kernel builds
 * it from `firstPaint` before its session is ready (the first layer, the
 * surface and the gates the server read), with `resolution` and
 * `policyRule` filled as a ready session fills them for that first layer.
 * The server resolved the visitor's policy, so the page's public state
 * reports it from hydration instead of from the engine's first `init()`.
 *
 * Without the `/init` answer or the envelope in `firstPaint` (a signed
 * test context), `resolution` stays as it was. A snapshot whose consent an
 * external source owns, or one that is not a policies session, is
 * returned as it is.
 *
 * @param current - The snapshot the server rendered the page from.
 * @param firstPaint - The resolved first paint.
 * @returns A frozen snapshot, or `current`.
 * @internal
 */
export const firstPaintBootSnapshot = function firstPaintBootSnapshot(
	current: ConsentSnapshot,
	firstPaint: FirstPaintPayload
): ConsentSnapshot {
	if (current.contract !== 2 || current.externalPermissions !== undefined) {
		return current;
	}
	const next = nextSessionSnapshot(current, {
		activeUI: undefined,
		codeServices: current.codeServices ?? null,
		firstPaint,
		hasPolicyBackend: true,
		now: current.evaluatedAt,
		privacySignals: current.privacySignals,
		refusedServices: current.refusedServices,
		session: null,
		vendorChoice: current.vendorChoice,
		vendors: current.vendors,
		view: null,
	});
	const view = firstPaint.init?.view as unknown as V3InitOutput | undefined;
	const controls = (
		firstPaint.surface?.envelope as
			| { controls?: readonly Control[] }
			| undefined
	)?.controls;
	if (!view?.policy || (!controls && firstPaint.firstLayer !== 'none')) {
		return Object.freeze({ ...next, revision: current.revision });
	}
	const matched = matchedResolutionOf(
		toClientPolicy(view),
		controls ?? [],
		view.resolution,
		firstPaint.firstLayer
	);
	const territory = (
		view.resolution as { place?: { territory?: string | null } } | undefined
	)?.place?.territory;
	const location = next.location ?? resolveSessionLocation(territory);
	return Object.freeze({
		...next,
		location,
		policyRule: matched.policy,
		resolution: matched,
		revision: current.revision,
	});
};
