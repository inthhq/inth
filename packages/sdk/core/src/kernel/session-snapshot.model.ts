/**
 * The contract-2 snapshot (impl/sdk.md §3.2): the session's policy, view
 * and gates, plus the contract-1 fields derived from them for one major.
 * `effectivePermissions[p]` is the gate of `purpose:p`, so every consumer
 * of permissions reads the session's gates.
 *
 * Imports none of the rule evaluator: the contract-1 fields that have no
 * contract-2 meaning (`policyRule`, `evaluationPolicy`, `resolution`)
 * keep the pending boot snapshot's stubs.
 */

import type { FirstLayer } from '@inth/policy-packs/envelope';
import type { OperationKey, Purpose } from '@inth/policy-packs/types';
import { PURPOSES, syntheticKey } from '@inth/policy-packs/vocabulary';
import type { V3InitOutput } from '@inth/sdk-schema/v3';

import type {
	ConsentSnapshot,
	ConsentState,
	FirstPaintPayload,
	KernelActiveUI,
	KernelPrivacySignals,
	SignalObservations,
} from '../consent-kernel.model';
import type {
	OptionalConsentCategory,
	PromptRequirement,
	RestrictionReason,
} from '../consent-record/types';
import type { ClientPolicy } from '../session/client-policy.model';
import { externalPurposeGates } from '../session/external';
import {
	firstPaintGates,
	firstPaintPolicy,
} from '../session/first-paint-surface';
import type { ConsentSession, SessionGateResult } from '../session/session';
import type { SessionView } from '../session/view';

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
	readonly codeServices: Readonly<Record<string, Purpose>> | null;
}

/** What the kernel holds next to the session. */
export interface SessionSnapshotInput {
	/** `null` until `init()` creates the session. */
	session: ConsentSession | null;
	/** The view the session last published. */
	view: SessionView | null;
	codeServices: Readonly<Record<string, Purpose>> | null;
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
		permissions[purpose] = gates.get(syntheticKey(purpose))?.open === true;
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
	return {
		contract: session.contract,
		firstLayer,
		held: input.view?.held ?? false,
		pending: input.view?.pending ?? 0,
		policy: session.view?.hashes.policy ?? null,
		revision: input.view?.revision ?? 'root',
		status: session.status,
	};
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
	if (input.firstPaint !== undefined && input.externalPermissions === undefined) {
		return firstPaintGates(input.firstPaint);
	}
	if (input.session !== null) {
		return input.session.gates;
	}
	return NO_GATES;
};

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
		!external && firstPaint !== undefined && (session === null || status === 'pending');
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
	const sessionView = sessionViewOf(input, firstLayer);
	const gpc = input.privacySignals.gpc.active;
	const experimentPending =
		patch.experimentPending ?? current.experimentPending;
	const policyPending =
		(external && !input.hasPolicyBackend) || usingFirstPaint
			? false
			: status === 'pending';
	const next: ConsentSnapshot = {
		...current,
		...patch,
		activeUI: activeUIOf(
			input.activeUI,
			firstLayer,
			experimentPending,
			external
		),
		codeServices: input.codeServices,
		contract: 2,
		effectivePermissions: stable(
			current.effectivePermissions,
			permissionsOf(gates)
		),
		evaluatedAt: input.now,
		externalPermissions,
		firstLayer,
		gates,
		iabVendorCheck: session?.iabVendorCheck ?? null,
		model: 'policy-packs',
		nextDeadline: nextDeadlineOf(gates),
		policy:
			session?.policy ?? (usingFirstPaint ? firstPaintPolicy(firstPaint) : null),
		policyPending,
		privacySignals: input.privacySignals,
		promptRequirement: PROMPTS[firstLayer],
		registration: view?.registration ?? null,
		restrictions: stable(current.restrictions, restrictionsOf(gates)),
		revision: current.revision + 1,
		scriptRegistry: view?.scriptRegistry ?? null,
		session: sessionView && stable(current.session, sessionView),
		signals: stable(current.signals, { gpc }),
		subject: subjectOf(current.subject, session?.subjectId),
		wording:
			view?.wording ??
			((usingFirstPaint ? firstPaint.surface?.view?.wording : null) as ConsentSnapshot['wording']) ??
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
