/**
 * Envelope controls → acts (impl/sdk.md §3.4 "Mapping controls to acts",
 * api.md §4.2). Pure: the session stamps ids, revisions and captures.
 *
 * One press can produce several acts when it mixes directions; restrictive
 * acts come first. Each act carries every decision its control implies.
 */

import type { Control, Envelope } from '@inth/policies/envelope';
import {
	grantGranularity,
	migratedDenial,
	policyIndex,
} from '@inth/policies/gate';
import { canResolicit, restrictionCovers } from '@inth/policies/state';
import type { Action, Refusal, SessionState } from '@inth/policies/state';
import type {
	Activity,
	Instant,
	OperationKey,
	Purpose,
	ResolvedPolicy,
} from '@inth/policies/types';
import type {
	V3AdapterRecord,
	V3CommandTarget,
	V3Decision,
} from '@inth/sdk-schema/v3';

import { decisionsTarget, operationTarget } from './wire-command.model';

/** An act before the session gives it ids, revisions and captures. */
export interface ActDraft {
	action: Action;
	target: V3CommandTarget;
	control: string;
	decisions?: V3Decision[];
	right?: string;
	step?: 1 | 2;
	/** `signal.applied`: the right's activity/right pairs. */
	bindings?: { activity: Activity; right: string }[];
	/** Adapter records carried on the final command of a press or save. */
	adapters?: readonly V3AdapterRecord[];
}

/** Attaches adapter records to the final draft only (NOTES 20a). */
export const attachAdapters = function attachAdapters<T extends ActDraft>(
	drafts: readonly T[],
	adapters: readonly V3AdapterRecord[] | undefined
): T[] {
	if (adapters === undefined || adapters.length === 0 || drafts.length === 0) {
		return [...drafts];
	}
	const copy = adapters.map((record) => ({ ...record }));
	return drafts.map((draft, index) =>
		index === drafts.length - 1 ? { ...draft, adapters: copy } : draft
	);
};

const PURPOSE_PREFIX = 'purpose:';

/** Sorted sources of the consent constraints a decision answers. */
const sourcesOf = function sourcesOf(
	policy: ResolvedPolicy,
	operation: OperationKey,
	purpose: Purpose,
	activity?: Activity
): string[] {
	const sources = new Set<string>();
	for (const c of policyIndex(policy).constraints.get(operation) ?? []) {
		if (
			c.purpose === purpose &&
			c.requirement === 'consent' &&
			(activity === undefined
				? !c.separate
				: c.separate && c.activity === activity)
		) {
			for (const s of c.sources) {
				sources.add(s);
			}
		}
	}
	return [...sources].sort();
};

const decision = function decision(
	policy: ResolvedPolicy,
	operation: OperationKey,
	purpose: Purpose,
	value: boolean,
	activity?: Activity
): V3Decision {
	const d: V3Decision = {
		constraintSources: sourcesOf(policy, operation, purpose, activity),
		operation,
		purpose,
		value,
	};
	if (activity !== undefined) {
		d.activity = activity;
	}
	return d;
};

/** Consent purposes of an operation (those with a non-separate consent constraint). */
const consentPurposes = function consentPurposes(
	policy: ResolvedPolicy,
	key: OperationKey
): Purpose[] {
	const purposes = new Set<Purpose>();
	for (const c of policyIndex(policy).constraints.get(key) ?? []) {
		if (c.requirement === 'consent' && !c.separate) {
			purposes.add(c.purpose);
		}
	}
	return [...purposes].sort();
};

const decisionKey = (d: V3Decision): string =>
	`${d.operation}|${d.purpose}|${d.activity ?? ''}`;

const unique = function unique(decisions: V3Decision[]): V3Decision[] {
	const seen = new Map<string, V3Decision>();
	for (const d of decisions) {
		seen.set(decisionKey(d), d);
	}
	return [...seen.values()].sort((a, b) =>
		decisionKey(a) < decisionKey(b) ? -1 : 1
	);
};

type DecisionTarget = Pick<V3Decision, 'operation' | 'purpose' | 'activity'>;

/** The envelope switch that shows this decision's current value. */
const switchFor = function switchFor(
	env: Envelope,
	d: DecisionTarget
): Control | undefined {
	return env.controls.find((c) => {
		if (d.activity !== undefined) {
			return (
				c.kind === 'separate-switch' &&
				c.operation === d.operation &&
				c.activity === d.activity &&
				c.purposes?.[0] === d.purpose
			);
		}
		if (d.operation.startsWith(PURPOSE_PREFIX)) {
			return c.kind === 'purpose-switch' && c.id === d.operation;
		}
		return (
			c.kind === 'operation-switch' &&
			c.operation === d.operation &&
			c.purposes?.includes(d.purpose) === true
		);
	});
};

/**
 * A decision's current value. The envelope's switch value already folds
 * expiry and invalidation (an expired grant reads `unanswered`); without a
 * switch, the mirror's latest grant or refusal of that target in the
 * envelope's scope.
 */
const currentValue = function currentValue(
	state: SessionState,
	env: Envelope,
	d: DecisionTarget
): boolean | 'unanswered' {
	const shown = switchFor(env, d)?.value;
	if (shown !== undefined) {
		return shown;
	}
	const scope = env.controls[0]?.scope ?? 'device';
	const same = (x: { target: string; activity?: string; purpose?: string }) =>
		x.target === d.operation &&
		x.activity === d.activity &&
		(d.activity === undefined || x.purpose === d.purpose);
	const latest = [
		...state.grants.filter((g) => g.scope === scope && same(g)),
		...state.refusals.filter((r) => r.scope === scope && same(r)),
	].reduce<{ seq: number; granted: boolean } | null>(
		(best, x) =>
			best === null || x.seq > best.seq
				? { granted: 'by' in x, seq: x.seq }
				: best,
		null
	);
	return latest === null ? 'unanswered' : latest.granted;
};

/** Restrictive acts for `decisions`: `withdraw` for granted ones, `refuse` for the rest. */
const restrictiveActs = function restrictiveActs(
	state: SessionState,
	env: Envelope,
	decisions: V3Decision[],
	control: string
): ActDraft[] {
	const off = unique(decisions.map((d) => ({ ...d, value: false })));
	const granted: V3Decision[] = [];
	const unanswered: V3Decision[] = [];
	for (const d of off) {
		(currentValue(state, env, d) === true ? granted : unanswered).push(d);
	}
	const acts: ActDraft[] = [];
	if (unanswered.length > 0) {
		acts.push({
			action: 'refuse',
			control,
			decisions: unanswered,
			target: decisionsTarget(unanswered),
		});
	}
	if (granted.length > 0) {
		acts.push({
			action: 'withdraw',
			control,
			decisions: granted,
			target: decisionsTarget(granted),
		});
	}
	return acts;
};

const grantAct = function grantAct(
	decisions: V3Decision[],
	control: string
): ActDraft[] {
	if (decisions.length === 0) {
		return [];
	}
	const on = unique(decisions.map((d) => ({ ...d, value: true })));
	return [
		{ action: 'grant', control, decisions: on, target: decisionsTarget(on) },
	];
};

/** Separate switches nested under `parent` (D23). */
const separateUnder = function separateUnder(
	policy: ResolvedPolicy,
	env: Envelope,
	parent: string
): V3Decision[] {
	return env.controls
		.filter(
			(c) =>
				c.kind === 'separate-switch' &&
				c.parent === parent &&
				c.operation !== undefined &&
				c.activity !== undefined
		)
		.map((c) =>
			decision(
				policy,
				c.operation as OperationKey,
				(c.purposes?.[0] ?? 'functionality') as Purpose,
				false,
				c.activity
			)
		);
};

/** accept-all: grants what the control lists; never guardian-only or separate constraints. */
export const acceptAllActs = function acceptAllActs(
	policy: ResolvedPolicy,
	control: Control
): ActDraft[] {
	const decisions: V3Decision[] = [];
	for (const q of control.grants?.purposes ?? []) {
		decisions.push(decision(policy, `${PURPOSE_PREFIX}${q}`, q, true));
	}
	for (const key of control.grants?.operations ?? []) {
		for (const q of consentPurposes(policy, key)) {
			decisions.push(decision(policy, key, q, true));
		}
	}
	return grantAct(decisions, control.id);
};

/** reject-all: refuses what the control lists, separate constraints included. */
export const rejectAllActs = function rejectAllActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control
): ActDraft[] {
	const decisions: V3Decision[] = [];
	const parents = new Set<string>();
	for (const q of control.refuses?.purposes ?? []) {
		parents.add(`purpose:${q}`);
		decisions.push(decision(policy, `${PURPOSE_PREFIX}${q}`, q, false));
	}
	for (const key of control.refuses?.operations ?? []) {
		parents.add(`op:${key}`);
		for (const q of consentPurposes(policy, key)) {
			decisions.push(decision(policy, key, q, false));
		}
	}
	// Include separate switches by parent as well as by their own targets.
	for (const c of env.controls) {
		if (
			c.kind === 'separate-switch' &&
			c.operation !== undefined &&
			c.activity !== undefined &&
			((c.parent !== undefined && parents.has(c.parent)) ||
				parents.has(`op:${c.operation}`) ||
				(c.purposes ?? []).some((q) => parents.has(`purpose:${q}`)))
		) {
			decisions.push(
				decision(
					policy,
					c.operation,
					(c.purposes?.[0] ?? 'functionality') as Purpose,
					false,
					c.activity
				)
			);
		}
	}
	return restrictiveActs(state, env, decisions, control.id);
};

/**
 * Whether turning a purpose switch on grants this nested operation switch:
 * only when the purpose is granted per operation (§3.4), never a locked
 * one, and never one shown only for its migrated vendor denial, which only
 * a grant from its own switch clears (D11, final-shape §5).
 */
const purposeGrants = function purposeGrants(
	policy: ResolvedPolicy,
	state: SessionState,
	q: Purpose,
	op: Control
): boolean {
	const key = op.operation;
	if (
		key === undefined ||
		op.disabled === true ||
		grantGranularity(policy, q) !== 'operation'
	) {
		return false;
	}
	const index = policyIndex(policy);
	const resolved = index.operations.get(key);
	return (
		resolved === undefined ||
		!migratedDenial(state, resolved, index.constraints.get(key) ?? [])
	);
};

/** Decisions a switch control stands for when set to `value`. */
const switchDecisions = function switchDecisions(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control,
	value: boolean
): V3Decision[] {
	switch (control.kind) {
		case 'purpose-switch': {
			const [q] = control.purposes ?? [];
			if (q === undefined) {
				return [];
			}
			const out = [decision(policy, `${PURPOSE_PREFIX}${q}`, q, value)];
			const nested = env.controls.filter(
				(c) => c.kind === 'operation-switch' && c.parent === control.id
			);
			for (const op of nested) {
				if (
					op.operation !== undefined &&
					(!value || purposeGrants(policy, state, q, op))
				) {
					out.push(decision(policy, op.operation, q, value));
				}
			}
			if (!value) {
				out.push(...separateUnder(policy, env, control.id));
				for (const op of nested) {
					out.push(...separateUnder(policy, env, op.id));
				}
			}
			return out;
		}
		case 'operation-switch': {
			const key = control.operation;
			if (key === undefined) {
				return [];
			}
			const out = (control.purposes ?? consentPurposes(policy, key)).map((q) =>
				decision(policy, key, q, value)
			);
			if (!value) {
				out.push(...separateUnder(policy, env, control.id));
			}
			return out;
		}
		case 'separate-switch': {
			const [q] = control.purposes ?? [];
			if (
				q === undefined ||
				control.operation === undefined ||
				control.activity === undefined
			) {
				return [];
			}
			return [decision(policy, control.operation, q, value, control.activity)];
		}
		default:
			return [];
	}
};

/** Saved value of a switch in the envelope; `unanswered` counts as off. */
const savedValue = (control: Control): boolean => control.value === true;

const hasOperationSwitches = (env: Envelope, purposeId: string): boolean =>
	env.controls.some(
		(c) => c.kind === 'operation-switch' && c.parent === purposeId
	);

/**
 * Decisions for untouched preselected switches, kept apart from explicit draft
 * edits: under per-operation switches, grants only operation switches (never
 * expanding a purpose switch); under per-purpose switches, grants the purpose
 * switch.
 */
const preselectedDecisions = function preselectedDecisions(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	excluded: ReadonlyMap<string, boolean> | ReadonlySet<string>
): V3Decision[] {
	const out: V3Decision[] = [];
	for (const control of env.controls) {
		if (
			excluded.has(control.id) ||
			control.disabled === true ||
			control.value !== 'unanswered' ||
			control.preselected !== true
		) {
			continue;
		}
		if (
			control.kind === 'purpose-switch' &&
			hasOperationSwitches(env, control.id)
		) {
			continue;
		}
		out.push(...switchDecisions(policy, state, env, control, true));
	}
	return out;
};

/**
 * The expanding decisions a save may send beside its own restrictive ones.
 * The engine refuses a whole grant when a refusal recorded after the view
 * covers any part of its target, and a save's refusals are recorded first.
 * So a decision that one of them covers could never take effect, and would
 * take the rest of its act down with it: it is left out, and the switch
 * stays as the refusal leaves it. A separate refusal covers only the same
 * separate constraint (D23).
 */
export const dropCoveredByRefusals = function dropCoveredByRefusals(
	policy: ResolvedPolicy,
	expanding: readonly V3Decision[],
	off: readonly V3Decision[]
): V3Decision[] {
	if (expanding.length === 0 || off.length === 0) {
		return [...expanding];
	}
	const offKeys = new Set(off.map(decisionKey));
	const ordinaryOff = off.filter((d) => d.activity === undefined);
	return expanding.filter(
		(d) =>
			!offKeys.has(decisionKey(d)) &&
			!ordinaryOff.some((r) =>
				restrictionCovers(policy, r.operation, d.operation)
			)
	);
};

/** An objection switch: off sends `object`, back on sends the matching `lift`. */
export const objectionActs = function objectionActs(
	control: Control,
	value: boolean
): ActDraft[] {
	if (control.operation === undefined) {
		return [];
	}
	return [
		{
			action: value ? 'opt-back-in' : 'object',
			control: control.id,
			target: operationTarget(control.operation),
		},
	];
};

/**
 * Whether a purpose switch defers to nested per-operation switches for
 * untouched save decisions, so saving acts at the operation level without
 * answering disabled operations or cancelling sibling operation grants.
 */
const defersToOperationSwitches = (
	policy: ResolvedPolicy,
	env: Envelope,
	control: Control
): boolean => {
	const [q] = control.purposes ?? [];
	return (
		control.kind === 'purpose-switch' &&
		q !== undefined &&
		grantGranularity(policy, q) === 'operation' &&
		hasOperationSwitches(env, control.id)
	);
};

/**
 * Whether `state.refusals` already holds a standing (not aged-out) refusal in
 * `control.scope` covering `control` (for instance recorded after a captured
 * view was taken, or on a parent purpose before a new service was added to
 * that purpose).
 */
const alreadyRefusedInState = function alreadyRefusedInState(
	policy: ResolvedPolicy,
	state: SessionState,
	control: Control,
	at?: Instant
): boolean {
	const standing = (r: Refusal): boolean =>
		at === undefined || !canResolicit(r.at, policy, at);
	const { scope } = control;
	switch (control.kind) {
		case 'purpose-switch':
			return state.refusals.some(
				(r) =>
					r.scope === scope &&
					r.activity === undefined &&
					r.target === control.id &&
					standing(r)
			);
		case 'operation-switch': {
			const { operation } = control;
			if (operation === undefined) {
				return false;
			}
			const purposeKeys = new Set(
				(control.purposes ?? []).map((q) => `${PURPOSE_PREFIX}${q}`)
			);
			if (control.parent !== undefined) {
				purposeKeys.add(control.parent);
			}
			return state.refusals.some(
				(r) =>
					r.scope === scope &&
					r.activity === undefined &&
					(r.target === operation || purposeKeys.has(r.target)) &&
					standing(r)
			);
		}
		case 'separate-switch': {
			const [purpose] = control.purposes ?? [];
			const { activity, operation } = control;
			if (
				operation === undefined ||
				purpose === undefined ||
				activity === undefined
			) {
				return false;
			}
			const purposeKey = `${PURPOSE_PREFIX}${purpose}`;
			return state.refusals.some(
				(r) =>
					r.scope === scope &&
					((r.activity === activity &&
						r.target === operation &&
						r.purpose === purpose) ||
						(r.activity === undefined &&
							(r.target === operation || r.target === purposeKey))) &&
					standing(r)
			);
		}
		default:
			return false;
	}
};

/** Whether `key` is a synthetic operation in `policy` (not a site operation). */
const isSyntheticOperation = (
	policy: ResolvedPolicy,
	key: OperationKey
): boolean => policyIndex(policy).operations.get(key)?.synthetic === true;

/**
 * Whether `policy` has any site operation with an ordinary (non-separate)
 * consent constraint for `purpose`. Purposes shown only as containers for
 * separate switches or synthetic operations have none.
 */
const hasOrdinaryConsentForPurpose = (
	policy: ResolvedPolicy,
	purpose: Purpose
): boolean =>
	policy.constraints.some(
		(c) =>
			c.purpose === purpose &&
			c.requirement === 'consent' &&
			!c.separate &&
			policyIndex(policy).operations.get(c.operation)?.synthetic === false
	);

const isUntouchedSwitchKind = (kind: Control['kind']): boolean =>
	kind === 'purpose-switch' ||
	kind === 'operation-switch' ||
	kind === 'separate-switch';

const excludedOperationKeys = function excludedOperationKeys(
	env: Envelope,
	excluded: ReadonlyMap<string, boolean> | ReadonlySet<string>
): Set<OperationKey> {
	const out = new Set<OperationKey>();
	for (const control of env.controls) {
		if (
			control.kind === 'operation-switch' &&
			control.operation !== undefined &&
			excluded.has(control.id)
		) {
			out.add(control.operation);
		}
	}
	return out;
};

const isUntouchedOffSwitch = function isUntouchedOffSwitch(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control,
	excluded: ReadonlyMap<string, boolean> | ReadonlySet<string>,
	excludedOperations: ReadonlySet<OperationKey>,
	at?: Instant
): boolean {
	if (
		!isUntouchedSwitchKind(control.kind) ||
		excluded.has(control.id) ||
		control.disabled === true ||
		control.value !== 'unanswered' ||
		control.preselected === true
	) {
		return false;
	}
	if (defersToOperationSwitches(policy, env, control)) {
		return false;
	}
	if (
		control.kind === 'operation-switch' &&
		((control.parent !== undefined && excluded.has(control.parent)) ||
			(control.operation !== undefined &&
				excludedOperations.has(control.operation)))
	) {
		return false;
	}
	return !alreadyRefusedInState(policy, state, control, at);
};

const refusalDecisionsForControl = function refusalDecisionsForControl(
	policy: ResolvedPolicy,
	control: Control
): V3Decision[] {
	if (control.kind === 'purpose-switch') {
		const [q] = control.purposes ?? [];
		return q !== undefined && hasOrdinaryConsentForPurpose(policy, q)
			? [decision(policy, `${PURPOSE_PREFIX}${q}`, q, false)]
			: [];
	}
	if (control.kind === 'operation-switch') {
		const key = control.operation;
		if (key === undefined || isSyntheticOperation(policy, key)) {
			return [];
		}
		return consentPurposes(policy, key).map((q) =>
			decision(policy, key, q, false)
		);
	}
	const [q] = control.purposes ?? [];
	if (
		q === undefined ||
		control.operation === undefined ||
		control.activity === undefined ||
		isSyntheticOperation(policy, control.operation)
	) {
		return [];
	}
	return [decision(policy, control.operation, q, false, control.activity)];
};

/**
 * Refusal decisions for untouched enabled consent switches that are off and
 * unanswered (`value === 'unanswered'` and not `preselected`). Each switch is
 * refused at its own level: per-operation switches refuse the operation,
 * per-purpose switches refuse the purpose, and separate switches refuse their
 * separate constraint. Switches whose control, parent, or operation is already
 * in `excluded`, switches that have no ordinary site consent constraint (or
 * target synthetic operations), or switches already covered by a standing
 * refusal in `state`, are left alone.
 */
const untouchedRefusalDecisions = function untouchedRefusalDecisions(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	excluded: ReadonlyMap<string, boolean> | ReadonlySet<string>,
	at?: Instant
): V3Decision[] {
	const excludedOperations = excludedOperationKeys(env, excluded);
	const out: V3Decision[] = [];
	for (const control of env.controls) {
		if (
			isUntouchedOffSwitch(
				policy,
				state,
				env,
				control,
				excluded,
				excludedOperations,
				at
			)
		) {
			out.push(...refusalDecisionsForControl(policy, control));
		}
	}
	return out;
};

const hasMixedAnsweredNestedOperations = (
	env: Envelope,
	parentId: string
): boolean => {
	let hasGranted = false;
	let hasRefused = false;
	for (const nested of env.controls) {
		if (nested.kind !== 'operation-switch' || nested.parent !== parentId) {
			continue;
		}
		if (nested.value === true) {
			hasGranted = true;
		} else if (nested.value === false) {
			hasRefused = true;
		}
		if (hasGranted && hasRefused) {
			return true;
		}
	}
	return false;
};

const refusedNestedOperations = (
	env: Envelope,
	parentId: string,
	draft: ReadonlyMap<string, boolean>
): Set<OperationKey> => {
	const refused = new Set<OperationKey>();
	for (const nested of env.controls) {
		if (
			nested.kind === 'operation-switch' &&
			nested.parent === parentId &&
			nested.value === false &&
			nested.operation !== undefined &&
			draft.get(nested.id) !== true
		) {
			refused.add(nested.operation);
		}
	}
	return refused;
};

const renewalSwitchDecisions = (
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	control: Control,
	value: boolean,
	draft: ReadonlyMap<string, boolean>,
	renewingPurpose: boolean
): V3Decision[] => {
	const decisions = switchDecisions(policy, state, env, control, value);
	if (!(renewingPurpose && value)) {
		return decisions;
	}
	const refusedNested = refusedNestedOperations(env, control.id, draft);
	return refusedNested.size > 0
		? decisions.filter((d) => !refusedNested.has(d.operation))
		: decisions;
};

/**
 * Whether a renewing save records this purpose switch again: it is unchanged,
 * or it is on while its nested operations hold mixed answers.
 */
const renewsPurpose = function renewsPurpose(
	env: Envelope,
	control: Envelope['controls'][number],
	value: boolean,
	unchanged: boolean
): boolean {
	return (
		control.kind === 'purpose-switch' &&
		(unchanged || (value && hasMixedAnsweredNestedOperations(env, control.id)))
	);
};

/**
 * save: the draft's switches turned off become `refuse`/`withdraw`, those
 * turned on become one `grant`; restrictive acts first. When `includeUntouched`
 * is true (default for settings save), untouched enabled consent switches with
 * `value === 'unanswered'` are also saved at their own level (operations under
 * per-operation switches, purposes otherwise, and separate switches for
 * separate constraints): preselected switches are granted, and off switches
 * without a standing refusal are refused, matching what the screen shows.
 */
export const saveActs = function saveActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	draft: ReadonlyMap<string, boolean>,
	controlId = 'save',
	includeUntouched = controlId === 'save',
	excludedUntouched?: ReadonlyMap<string, boolean> | ReadonlySet<string>,
	at?: Instant,
	renewUnchanged = false
): ActDraft[] {
	const off: V3Decision[] = [];
	const coveringOff: V3Decision[] = [];
	const on: V3Decision[] = [];
	const objectOff: ActDraft[] = [];
	const objectOn: ActDraft[] = [];
	for (const [id, value] of draft) {
		const control = env.controls.find((c) => c.id === id);
		if (control === undefined || control.disabled === true) {
			continue;
		}
		const unchanged =
			control.value !== 'unanswered' && value === savedValue(control);
		const renewingPurpose =
			renewUnchanged && renewsPurpose(env, control, value, unchanged);
		if (unchanged && !renewingPurpose) {
			// A refusal already on record still covers expanding grants in this save.
			if (!value && control.kind !== 'objection-switch') {
				coveringOff.push(
					...switchDecisions(policy, state, env, control, false)
				);
			}
			continue;
		}
		if (control.kind === 'objection-switch') {
			(value ? objectOn : objectOff).push(...objectionActs(control, value));
			continue;
		}
		const decisions = renewalSwitchDecisions(
			policy,
			state,
			env,
			control,
			value,
			draft,
			renewingPurpose
		);
		if (value) {
			on.push(...decisions);
		} else {
			off.push(...decisions);
			coveringOff.push(...decisions);
		}
	}
	const excluded = excludedUntouched ?? draft;
	if (includeUntouched) {
		const untouchedRefusals = untouchedRefusalDecisions(
			policy,
			state,
			env,
			excluded,
			at
		);
		off.push(...untouchedRefusals);
		coveringOff.push(...untouchedRefusals);
	}
	const candidates = includeUntouched
		? [...on, ...preselectedDecisions(policy, state, env, excluded)]
		: on;
	const keptOn = dropCoveredByRefusals(policy, candidates, coveringOff);
	return [
		...restrictiveActs(state, env, off, controlId),
		...objectOff,
		...grantAct(keptOn, controlId),
		...objectOn,
	];
};

/**
 * Repeat save for adapter-only changes (e.g. TCF vendor toggles when no mapped
 * category changed): emits one act repeating the granted switches (or refused
 * switches when none are granted) so the command carries the new adapter record.
 */
export const repeatSaveActs = function repeatSaveActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	draft: ReadonlyMap<string, boolean>,
	controlId = 'save'
): ActDraft[] {
	const on: V3Decision[] = [];
	const off: V3Decision[] = [];
	for (const [id, value] of draft) {
		const control = env.controls.find((c) => c.id === id);
		if (control === undefined || control.disabled === true) {
			continue;
		}
		(value ? on : off).push(
			...switchDecisions(policy, state, env, control, value)
		);
	}
	if (on.length > 0) {
		return grantAct(on, controlId);
	}
	if (off.length > 0) {
		const refused = unique(off.map((d) => ({ ...d, value: false })));
		return [
			{
				action: 'refuse',
				control: controlId,
				decisions: refused,
				target: decisionsTarget(refused),
			},
		];
	}
	return [];
};

/** A joint-consent step: a grant by the step's actor (the caller checks who acts). */
export const consentStepActs = function consentStepActs(
	policy: ResolvedPolicy,
	control: Control,
	value: boolean
): ActDraft[] {
	const [q] = control.purposes ?? [];
	if (q === undefined || control.operation === undefined) {
		return [];
	}
	const operation = control.parent?.startsWith('op:')
		? control.operation
		: `${PURPOSE_PREFIX}${q}`;
	const d = decision(policy, operation, q, value);
	return value
		? grantAct([d], control.id)
		: [
				{
					action: 'refuse',
					control: control.id,
					decisions: [d],
					target: decisionsTarget([d]),
				},
			];
};

/** Whether a right is a limit right (every activity is `sensitive-use`). */
export const isLimitRight = (
	policy: ResolvedPolicy,
	right: string
): boolean => {
	const activities = policy.rights.find((r) => r.id === right)?.activities;
	return (
		activities !== undefined &&
		activities.length > 0 &&
		activities.every((a) => a === 'sensitive-use')
	);
};

/** A right link: `opt-out` / `limit` of the right. */
export const exerciseRightActs = function exerciseRightActs(
	policy: ResolvedPolicy,
	control: Control,
	right: string
): ActDraft[] {
	return [
		{
			action: isLimitRight(policy, right) ? 'limit' : 'opt-out',
			control: control.id,
			right,
			target: `right:${right}`,
		},
	];
};

/** A right lift step (`step` only when the right lifts in two steps). */
export const liftRightActs = function liftRightActs(
	control: Control,
	right: string,
	step?: 1 | 2
): ActDraft[] {
	const act: ActDraft = {
		action: 'opt-back-in',
		control: control.id,
		right,
		target: `right:${right}`,
	};
	if (step !== undefined) {
		act.step = step;
	}
	return [act];
};

const hasGrantedSiteOperation = (env: Envelope, purpose: Purpose): boolean => {
	const purposeId = `${PURPOSE_PREFIX}${purpose}`;
	return env.controls.some(
		(c) =>
			c.value === true &&
			((c.kind === 'operation-switch' && c.parent === purposeId) ||
				((c.kind === 'separate-switch' || c.kind === 'consent-step') &&
					c.purposes?.includes(purpose) === true))
	);
};

/**
 * close / continue: one `prompt.dismissed`. When the envelope's
 * `onClose`/`onContinue` refuses, it carries the refusals of unanswered
 * consent operations; saved decisions are untouched (D18).
 */
export const dismissActs = function dismissActs(
	policy: ResolvedPolicy,
	state: SessionState,
	env: Envelope,
	how: 'close' | 'continue'
): ActDraft[] {
	const refuses = (how === 'close' ? env.onClose : env.onContinue) === 'refuse';
	if (!refuses) {
		return [{ action: 'dismiss', control: how, target: 'prompt' }];
	}
	const reject = env.controls.find((c) => c.kind === 'reject-all');
	// Only unanswered consent operations; a saved grant or refusal is untouched (D18).
	const decisions = (
		reject === undefined
			? []
			: rejectAllActs(policy, state, env, reject).flatMap(
					(act) => act.decisions ?? []
				)
	).filter((d) => {
		if (currentValue(state, env, d) !== 'unanswered') {
			return false;
		}
		if (
			d.activity === undefined &&
			d.operation.startsWith(PURPOSE_PREFIX) &&
			grantGranularity(policy, d.purpose) === 'operation' &&
			hasGrantedSiteOperation(env, d.purpose)
		) {
			return false;
		}
		return true;
	});
	if (decisions.length === 0) {
		return [{ action: 'dismiss', control: how, target: 'prompt' }];
	}
	return [{ action: 'refuse', control: how, decisions, target: 'prompt' }];
};
