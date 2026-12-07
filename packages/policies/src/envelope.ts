/**
 * envelope(resolved, state, delivered, at) (spec §5). The envelope lists
 * what any UI must offer; free to vary are order inside an equal group and
 * non-locked text. The container is the site's (project `presentation`).
 * Scope is the site's base and declared operations, never synthetic purpose
 * operations, except that a separate constraint on a synthetic operation
 * gets its own switch.
 */

import { digest, sameCanonical } from './digest';
import {
	blockedByRestrictions,
	collectionNoticeDelivered,
	constraintReasons,
	grantGranularity,
	migratedDenial,
	NOTICE_AT_COLLECTION,
	noticeKind,
	policyIndex,
	settingsLinkShown,
	siteOperationBlockReason,
} from './gate';
import type { GateInput } from './gate';
import { compareToExact, pickExact } from './internal/calendar';
import { compareStrings, uniqueSorted } from './internal/order';
import { compareInstants } from './period';
import { canResolicit } from './state';
import type { Grant, Refusal, Scope } from './state';
import type {
	Activity,
	Actor,
	Bcp47,
	Constraint,
	Container,
	EdgeStyle,
	Hash,
	Id,
	OperationKey,
	Purpose,
	Requirement,
	ResolvedOperation,
	ResolvedPolicy,
} from './types';
import {
	ENGINE_VERSION,
	isSyntheticKey,
	PURPOSES,
	SETTINGS_LINK_NOTICE,
	syntheticKey,
} from './vocabulary';

export type FirstLayer = 'none' | 'notice' | 'choice';

export type ControlKind =
	| 'accept-all'
	| 'reject-all'
	| 'settings-link'
	| 'purpose-switch'
	| 'operation-switch'
	| 'separate-switch'
	| 'consent-step'
	| 'objection-switch'
	| 'right-link'
	| 'notice-at-collection-link'
	| 'acknowledge'
	| 'close'
	| 'signal-status';

export type LockReason =
	| 'exempt'
	| 'right-exercised'
	| 'signal-active'
	| 'prohibited'
	| 'needs-guardian';

export interface Control {
	id: string;
	kind: ControlKind;
	layer: 'first' | 'settings';
	group: string;
	weight?: 'equal';
	required: boolean;
	/** Label from the pack; code labels refused. */
	locked: boolean;
	scope: Scope;
	viewRevision: string;
	/** Initial value; unanswered leaves the gate closed and renders unchecked unless `preselected` is true. */
	value?: boolean | 'unanswered';
	/** Display default only: `true` when an unanswered switch starts on in UI. */
	preselected?: boolean;
	disabled?: boolean;
	lockReason?: LockReason;
	parent?: string;
	purposes?: readonly Purpose[];
	operation?: OperationKey;
	vendor?: Id | null;
	requirement?: Requirement;
	activity?: Activity;
	actor?: Actor;
	/** accept-all: what it grants (never guardian-only or separate constraints). */
	grants?: {
		operations: readonly OperationKey[];
		purposes: readonly Purpose[];
	};
	/** reject-all: what it refuses, separate constraints included. */
	refuses?: {
		operations: readonly OperationKey[];
		purposes: readonly Purpose[];
	};
	rights?: readonly Id[];
	exercised?: readonly Id[];
	titles?: Readonly<Record<Bcp47, string>>;
	icon?: 'ca-privacy-options';
	alternativeGroup?: Id;
	/**
	 * acknowledge: the notice its `notice.acknowledged` command names;
	 * `links:settings`: the settings-link notice it delivers (§5, §10.4).
	 */
	notice?: { id: Id; version: Hash };
}

export interface Envelope {
	engine: string;
	firstLayer: FirstLayer;
	/**
	 * The site's container for the place (its project `presentation`), else
	 * `DEFAULT_CONTAINER`. It is the layout the stock UI renders: never
	 * derived from the first layer, and a host prop does not replace it. The
	 * SDK's layout resolver still applies the legal limits (blocking, phone).
	 */
	container: Container;
	edgeStyle: EdgeStyle;
	/** `true` when the site asked to block and `pageBlocking` is `allowed`. */
	blocking: boolean;
	rejectOnFirstLayer: boolean;
	equalProminence: boolean;
	onClose: 'nothing' | 'refuse';
	onContinue: 'nothing' | 'refuse';
	controls: readonly Control[];
	languages: { default: Bcp47 | null; offer: readonly Bcp47[] };
	/**
	 * Notice versions the envelope shows (§10.4): the first-layer notice when
	 * there is a first layer, and every persistent-link notice that is shown
	 * (a settings-link notice only when it discloses a site operation). An
	 * event whose envelope contains a version counts as its delivery.
	 */
	notices: readonly Hash[];
	hash: Hash;
}

export interface ViewContext {
	scope: Scope;
	/** Defaults to the state's revision for the scope. */
	viewRevision?: string;
	/** Signals the page sees now (for the status line). */
	signalsPresent?: boolean;
}

const siteOperations = (input: GateInput): ResolvedOperation[] =>
	input.policy.operations.filter((o) => !o.synthetic);

/**
 * Active consent-choice purposes for category-only, non-IAB policies when the
 * caller supplies `choicePurposes`. Always includes `'necessary'`. Returns
 * `null` when narrowing does not apply (absent input, any declared service
 * operation, or an IAB TCF policy).
 */
const effectiveChoicePurposes = function effectiveChoicePurposes(
	input: GateInput
): ReadonlySet<Purpose> | null {
	if (input.choicePurposes === undefined) {
		return null;
	}
	if (
		!input.policy.operations.every((o) => isSyntheticKey(o.key)) ||
		input.policy.adapters?.some((a) => a.kind === 'iab-tcf')
	) {
		return null;
	}
	const allowed = new Set<Purpose>(['necessary']);
	for (const purpose of input.choicePurposes) {
		if ((PURPOSES as readonly string[]).includes(purpose)) {
			allowed.add(purpose);
		}
	}
	return allowed;
};

const inChoiceScope = (
	op: ResolvedOperation,
	choiceSet: ReadonlySet<Purpose> | null
): boolean => choiceSet === null || op.purposes.some((q) => choiceSet.has(q));

/**
 * In category-only narrowed mode, any remembered non-migrated ordinary purpose
 * refusal for an active optional purpose suppresses automatic choice prompts
 * for newly added categories until `canResolicit` passes.
 */
const hasRememberedChoiceRefusal = function hasRememberedChoiceRefusal(
	input: GateInput,
	choiceSet: ReadonlySet<Purpose>
): boolean {
	return input.state.refusals.some((r) => {
		if (
			r.migrated === true ||
			r.activity !== undefined ||
			!isSyntheticKey(r.target)
		) {
			return false;
		}
		const purpose = r.target.slice('purpose:'.length) as Purpose;
		return (
			purpose !== 'necessary' &&
			choiceSet.has(purpose) &&
			!canResolicit(r.at, input.policy, input.at)
		);
	});
};

const constraintsOf = (input: GateInput, key: OperationKey): Constraint[] =>
	policyIndex(input.policy).constraints.get(key) ?? [];

const met = (input: GateInput, op: ResolvedOperation, c: Constraint): boolean =>
	constraintReasons(input, op, c).reasons.length === 0;

const unmetConsent = (input: GateInput, op: ResolvedOperation): Constraint[] =>
	constraintsOf(input, op.key).filter(
		(c) => c.requirement === 'consent' && !met(input, op, c)
	);

/**
 * A refusal still remembered (refusalMin, reaskAfter) that answers a consent
 * constraint on the operation: an ordinary refusal of the operation or one
 * of its purposes, or a separate refusal naming the operation, the
 * constraint's purpose and its activity (D23).
 */
export const rememberedRefusal = function rememberedRefusal(
	input: GateInput,
	op: ResolvedOperation
): boolean {
	const targets = new Set([op.key, ...op.purposes.map(syntheticKey)]);
	const separate = constraintsOf(input, op.key).filter(
		(c) => c.requirement === 'consent' && c.separate
	);
	const answers = (r: Refusal): boolean =>
		r.activity === undefined
			? targets.has(r.target)
			: r.target === op.key &&
				separate.some(
					(c) => c.purpose === r.purpose && c.activity === r.activity
				);
	return input.state.refusals.some(
		(r) => answers(r) && !canResolicit(r.at, input.policy, input.at)
	);
};

/** Every non-consent constraint can still be met without a lift. */
const othersSatisfiable = function othersSatisfiable(
	input: GateInput,
	op: ResolvedOperation
): boolean {
	if (blockedByRestrictions(input, op.key).length > 0) {
		return false;
	}
	return constraintsOf(input, op.key).every((c) => {
		if (c.requirement === 'prohibited') {
			return false;
		}
		if (c.requirement === 'can-object') {
			return !constraintReasons(input, op, c).reasons.some(
				(r) => r.kind === 'objected'
			);
		}
		return true;
	});
};

/** §5 grantable(o). Each step is offered to the actor it needs. */
export const grantable = function grantable(
	input: GateInput,
	op: ResolvedOperation
): boolean {
	return (
		unmetConsent(input, op).length > 0 &&
		othersSatisfiable(input, op) &&
		!rememberedRefusal(input, op)
	);
};

/** A first-layer notice is undelivered; the settings link's never counts (§5). */
const noticeOutstanding = function noticeOutstanding(
	input: GateInput,
	op: ResolvedOperation
): boolean {
	return constraintsOf(input, op.key).some(
		(c) =>
			(c.requirement === 'notice' || c.requirement === 'can-object') &&
			constraintReasons(input, op, c).reasons.some(
				(r) =>
					r.kind === 'notice-undelivered' && r.notice !== SETTINGS_LINK_NOTICE
			)
	);
};

const LAYER_ORDER: readonly FirstLayer[] = ['none', 'notice', 'choice'];

/** §5 firstLayer: choice, notice or none, raised to the floor only for outstanding obligations. */
export const firstLayer = function firstLayer(input: GateInput): FirstLayer {
	const site = siteOperations(input);
	const choiceSet = effectiveChoicePurposes(input);
	const choiceOps =
		choiceSet === null
			? site
			: site.filter((op) => inChoiceScope(op, choiceSet));
	const choiceSuppressed =
		choiceSet !== null && hasRememberedChoiceRefusal(input, choiceSet);
	const needsChoice =
		!choiceSuppressed && choiceOps.some((op) => grantable(input, op));
	const needsNotice =
		site.some((op) => noticeOutstanding(input, op)) ||
		input.policy.operations.some(
			(op) => !collectionNoticeDelivered(input, op.key)
		);
	let layer: FirstLayer = 'none';
	if (needsChoice) {
		layer = 'choice';
	} else if (needsNotice) {
		layer = 'notice';
	}
	const floor = input.policy.settings.firstLayerFloor ?? 'none';
	// When category narrowing is active, never promote a notice/none layer to
	// 'choice' unless a narrowed consent operation is actually grantable (avoids
	// empty Accept/Reject traps on necessary-only or already-granted views with
	// an undelivered Notice at Collection, e.g. california_opt_in).
	let effectiveFloor: FirstLayer = floor;
	if (choiceSet !== null && floor === 'choice' && !needsChoice) {
		effectiveFloor = needsNotice ? 'notice' : 'none';
	}
	// An eligible outstanding obligation is one the first layer can still
	// answer: a grantable consent, or a notice not yet delivered (§4, §5).
	const outstanding = site.some(
		(op) =>
			!rememberedRefusal(input, op) &&
			othersSatisfiable(input, op) &&
			((!choiceSuppressed &&
				inChoiceScope(op, choiceSet) &&
				grantable(input, op)) ||
				noticeOutstanding(input, op) ||
				!collectionNoticeDelivered(input, op.key))
	);
	if (
		outstanding &&
		LAYER_ORDER.indexOf(effectiveFloor) > LAYER_ORDER.indexOf(layer)
	) {
		layer = effectiveFloor;
	}
	return layer;
};

// ---------------------------------------------------------------------------
// Controls

interface Builder {
	input: GateInput;
	view: ViewContext;
	viewRevision: string;
	controls: Control[];
}

const push = function push(
	b: Builder,
	control: Omit<Control, 'scope' | 'viewRevision'>
): void {
	b.controls.push({
		...control,
		scope: b.view.scope,
		viewRevision: b.viewRevision,
	});
};

const lockReason = function lockReason(
	input: GateInput,
	op: ResolvedOperation
): LockReason | undefined {
	const blocked = blockedByRestrictions(input, op.key);
	if (blocked.some((r) => r.kind === 'right-exercised')) {
		return 'right-exercised';
	}
	if (blocked.length > 0) {
		return 'signal-active';
	}
	if (
		constraintsOf(input, op.key).some((c) => c.requirement === 'prohibited')
	) {
		return 'prohibited';
	}
	return undefined;
};

/** The grant still counts: within consentMax, after invalidateGrantsBefore. */
const grantCurrent = function grantCurrent(
	input: GateInput,
	grant: Grant,
	purposes: readonly Purpose[]
): boolean {
	const { policy, at } = input;
	const deadline = pickExact(
		grant.at,
		policy.settings.consentMax ?? [],
		'earliest'
	);
	if (deadline !== null && compareToExact(at, deadline) >= 0) {
		return false;
	}
	return purposes.every((q) => {
		const before = policy.settings.invalidateGrantsBefore?.[q];
		return before === undefined || compareInstants(grant.at, before) > 0;
	});
};

/**
 * Saved value of a switch from the view scope's latest decision on that
 * target (§5): true for a grant that still counts, false for a remembered
 * refusal, else unanswered (an expired or invalidated grant, or a refusal
 * past refusalMin and reaskAfter, asks again).
 */
const switchValue = function switchValue(
	input: GateInput,
	target: OperationKey,
	match: { purpose?: Purpose; activity?: Activity; by?: Actor }
): boolean | 'unanswered' {
	const { state } = input;
	const scope = input.scope ?? 'device';
	const separate = match.activity !== undefined;
	const sameTarget = (d: Grant | Refusal): boolean =>
		d.scope === scope &&
		d.target === target &&
		d.activity === match.activity &&
		(!separate || d.purpose === match.purpose);
	const grants = state.grants.filter(
		(g) =>
			sameTarget(g) &&
			(match.by === undefined ||
				(match.by === 'guardian' ? g.by === 'guardian' : g.by === 'subject'))
	);
	// Turning a parent switch off (or reject-all) refuses a separate
	// constraint too, so an ordinary refusal of the operation or its
	// purpose answers a separate switch (D23).
	const parentRefusal = (r: Refusal): boolean =>
		separate &&
		r.scope === scope &&
		r.activity === undefined &&
		(r.target === target ||
			(match.purpose !== undefined &&
				r.target === syntheticKey(match.purpose)));
	const refusals = state.refusals.filter(
		(r) => sameTarget(r) || parentRefusal(r)
	);
	const latest = [...grants, ...refusals].reduce<Grant | Refusal | null>(
		(best, d) => (best === null || d.seq > best.seq ? d : best),
		null
	);
	if (latest === null) {
		return 'unanswered';
	}
	if (!('by' in latest)) {
		return canResolicit(latest.at, input.policy, input.at)
			? 'unanswered'
			: false;
	}
	let purposes: readonly Purpose[] = match.purpose ? [match.purpose] : [];
	if (match.purpose === undefined) {
		purposes = target.startsWith('purpose:')
			? [target.slice('purpose:'.length) as Purpose]
			: (policyIndex(input.policy).operations.get(target)?.purposes ?? []);
	}
	return grantCurrent(input, latest, purposes) ? true : 'unanswered';
};

const acceptAllMeets = (c: Constraint): boolean =>
	!c.separate && c.grantBy !== 'guardian';

const hasEmptyChoiceTargets = (
	accept: { operations: Set<OperationKey>; purposes: Set<Purpose> },
	refuse: { operations: Set<OperationKey>; purposes: Set<Purpose> }
): boolean =>
	accept.operations.size === 0 &&
	accept.purposes.size === 0 &&
	refuse.operations.size === 0 &&
	refuse.purposes.size === 0;

const choiceSiteOperations = (
	input: GateInput,
	choiceSet: ReadonlySet<Purpose> | null
): ResolvedOperation[] => {
	const ops = siteOperations(input);
	if (choiceSet === null) {
		return ops;
	}
	return ops.filter((op) => inChoiceScope(op, choiceSet));
};

const choiceControls = function choiceControls(
	b: Builder,
	layer: FirstLayer
): void {
	const { input } = b;
	const { settings } = input.policy;
	if (layer !== 'choice') {
		return;
	}
	const accept = {
		operations: new Set<OperationKey>(),
		purposes: new Set<Purpose>(),
	};
	const refuse = {
		operations: new Set<OperationKey>(),
		purposes: new Set<Purpose>(),
	};
	const choiceSet = effectiveChoicePurposes(input);
	const siteOps = choiceSiteOperations(input, choiceSet);
	const operationPurposes = new Set<Purpose>();
	// Scope is the site's base and declared operations, never synthetic
	// purpose operations (§5). Under per-operation granularity, each purpose
	// with a consent site operation records a purpose refusal on reject-all,
	// and records a purpose grant on accept-all only when every non-locked
	// consent-requiring site operation of that purpose is granted by accept-all
	// or already satisfied (separate consent constraints included).
	for (const op of siteOps) {
		const perPurpose = (c: Constraint): boolean =>
			isSyntheticKey(op.key) ||
			grantGranularity(input.policy, c.purpose) === 'purpose';
		// Reject-all is a remembered refusal of every consent operation in
		// scope, granted or separate ones included (§10.6, D23).
		for (const c of constraintsOf(input, op.key)) {
			if (c.requirement !== 'consent') {
				continue;
			}
			refuse.purposes.add(c.purpose);
			if (!perPurpose(c)) {
				refuse.operations.add(op.key);
			}
		}
		const unmet = unmetConsent(input, op);
		if (
			unmet.length === 0 ||
			!othersSatisfiable(input, op) ||
			rememberedRefusal(input, op)
		) {
			continue;
		}
		const ordinary = unmet.filter((c) => !c.separate);
		if (ordinary.length === 0 || ordinary.some((c) => !acceptAllMeets(c))) {
			continue;
		}
		for (const c of ordinary) {
			if (perPurpose(c)) {
				accept.purposes.add(c.purpose);
			} else {
				accept.operations.add(op.key);
				operationPurposes.add(c.purpose);
			}
		}
	}
	for (const q of operationPurposes) {
		const purposeSiteOps = siteOps.filter(
			(op) =>
				!isSyntheticKey(op.key) &&
				constraintsOf(input, op.key).some(
					(c) => c.purpose === q && c.requirement === 'consent'
				) &&
				siteOperationBlockReason(input, op.key) === null
		);
		const allCovered =
			purposeSiteOps.length > 0 &&
			purposeSiteOps.every((op) => {
				const opConstraints = constraintsOf(input, op.key);
				const consentForQ = opConstraints.filter(
					(c) => c.purpose === q && c.requirement === 'consent'
				);
				if (accept.operations.has(op.key)) {
					return consentForQ.every((c) => !c.separate || met(input, op, c));
				}
				return (
					othersSatisfiable(input, op) &&
					!migratedDenial(input.state, op, opConstraints) &&
					consentForQ.every((c) => met(input, op, c))
				);
			});
		if (allCovered) {
			accept.purposes.add(q);
		}
	}
	if (choiceSet !== null && hasEmptyChoiceTargets(accept, refuse)) {
		return;
	}
	const weight =
		settings.equalProminence === true ? { weight: 'equal' as const } : {};
	push(b, {
		grants: {
			operations: uniqueSorted(accept.operations),
			purposes: uniqueSorted(accept.purposes),
		},
		group: 'primary',
		id: 'accept-all',
		kind: 'accept-all',
		layer: 'first',
		locked: false,
		required: true,
		...weight,
	});
	push(b, {
		group: 'primary',
		id: 'reject-all',
		kind: 'reject-all',
		layer: settings.rejectOnFirstLayer === true ? 'first' : 'settings',
		locked: false,
		refuses: {
			operations: uniqueSorted(refuse.operations),
			purposes: uniqueSorted(refuse.purposes),
		},
		required: settings.rejectOnFirstLayer === true,
		...weight,
	});
};

/** Site operations a standing migrated vendor denial closes (D11). */
const deniedOperations = function deniedOperations(
	input: GateInput
): Set<OperationKey> {
	return new Set(
		siteOperations(input)
			.filter((op) =>
				migratedDenial(input.state, op, constraintsOf(input, op.key))
			)
			.map((op) => op.key)
	);
};

const isPurposePreselected = (policy: ResolvedPolicy, q: Purpose): boolean =>
	policy.settings.preselected === 'allowed' &&
	q !== 'necessary' &&
	policy.preselected.includes(q);

const isOperationPreselected = (
	input: GateInput,
	op: ResolvedOperation,
	value: boolean | 'unanswered',
	options: {
		denied: ReadonlySet<OperationKey>;
		reason: LockReason | undefined;
	}
): boolean =>
	value === 'unanswered' &&
	options.reason === undefined &&
	!options.denied.has(op.key) &&
	op.purposes.length > 0 &&
	op.purposes.every(
		(p) =>
			isPurposePreselected(input.policy, p) &&
			switchValue(input, syntheticKey(p), {}) === 'unanswered'
	);

const operationSwitchControl = function operationSwitchControl(
	input: GateInput,
	op: ResolvedOperation,
	q: Purpose,
	options: {
		consent: readonly Constraint[];
		denied: ReadonlySet<OperationKey>;
		purposes: readonly Purpose[];
		reason: LockReason | undefined;
	}
): Omit<Control, 'scope' | 'viewRevision'> {
	const value = switchValue(input, op.key, {});
	const control: Omit<Control, 'scope' | 'viewRevision'> = {
		disabled: options.reason !== undefined,
		group: `vendor:${op.vendor ?? ''}`,
		id: `op:${op.key}@${q}`,
		kind: 'operation-switch',
		layer: 'settings',
		lockReason: options.reason,
		locked: false,
		operation: op.key,
		parent: `purpose:${q}`,
		purposes: options.purposes.length > 0 ? options.purposes : op.purposes,
		required: true,
		requirement: options.consent.length > 0 ? 'consent' : undefined,
		value,
		vendor: op.vendor,
	};
	if (isOperationPreselected(input, op, value, options)) {
		control.preselected = true;
	}
	return control;
};

const derivePurposeSwitchValue = function derivePurposeSwitchValue(
	policy: ResolvedPolicy,
	q: Purpose,
	rawValue: boolean | 'unanswered',
	opControls: readonly Omit<Control, 'scope' | 'viewRevision'>[]
): boolean | 'unanswered' {
	if (grantGranularity(policy, q) !== 'operation' || opControls.length === 0) {
		return rawValue;
	}
	const enabledOpControls = opControls.filter((c) => !c.disabled);
	if (enabledOpControls.length === 0) {
		return rawValue;
	}
	if (enabledOpControls.every((c) => c.value === true)) {
		return true;
	}
	if (enabledOpControls.every((c) => c.value === false)) {
		return false;
	}
	if (enabledOpControls.every((c) => c.value === 'unanswered')) {
		return rawValue === false ? false : 'unanswered';
	}
	return 'unanswered';
};

const switchControls = function switchControls(b: Builder): void {
	const { input } = b;
	const denied = deniedOperations(input);
	const consentPurposes = (op: ResolvedOperation): Purpose[] =>
		op.purposes.filter((p) =>
			constraintsOf(input, op.key).some(
				(c) => c.requirement === 'consent' && c.purpose === p
			)
		);
	const choiceSet = effectiveChoicePurposes(input);
	const later: (() => void)[] = [];
	for (const q of PURPOSES) {
		if (choiceSet !== null && !choiceSet.has(q)) {
			continue;
		}
		const ops = input.policy.operations.filter(
			(op) =>
				(!op.synthetic || op.key === syntheticKey(q)) &&
				(constraintsOf(input, op.key).some(
					(c) => c.requirement === 'consent' && c.purpose === q
				) ||
					(denied.has(op.key) && op.purposes.includes(q)))
		);
		if (ops.length === 0) {
			continue;
		}
		const siteOps = ops.filter((op) => !op.synthetic);
		const hasSeparateOnSynthetic = ops.some(
			(op) =>
				op.synthetic && constraintsOf(input, op.key).some((c) => c.separate)
		);
		if (siteOps.length === 0 && !hasSeparateOnSynthetic) {
			continue;
		}
		const rawValue = switchValue(input, syntheticKey(q), {});
		const opControls: Omit<Control, 'scope' | 'viewRevision'>[] = [];
		for (const op of ops) {
			const consent = constraintsOf(input, op.key).filter(
				(c) => c.requirement === 'consent' && c.purpose === q
			);
			const reason = lockReason(input, op);
			// One entry per operation and purpose (D20); a migrated denial
			// always gets the operation's own switch (§5).
			const ownSwitch =
				!op.synthetic &&
				!isSyntheticKey(op.key) &&
				((grantGranularity(input.policy, q) === 'operation' &&
					consent.length > 0) ||
					denied.has(op.key));
			const entry = `op:${op.key}@${q}`;
			if (ownSwitch) {
				opControls.push(
					operationSwitchControl(input, op, q, {
						consent,
						denied,
						purposes: consentPurposes(op),
						reason,
					})
				);
			}
			later.push(() => {
				const parent = ownSwitch ? entry : `purpose:${q}`;
				// One switch per separate step: equivalent constraints share it,
				// distinct required actors get their own (D16, D23).
				const steps = new Map<string, Constraint>();
				for (const c of consent.filter((x) => x.separate)) {
					const base = `sep:${op.key}#${q}#${c.activity}`;
					steps.set(c.grantBy === 'person' ? base : `${base}@${c.grantBy}`, c);
				}
				for (const [id, c] of steps) {
					push(b, {
						activity: c.activity,
						actor: c.grantBy,
						disabled: reason !== undefined,
						group: parent,
						id,
						kind: 'separate-switch',
						layer: 'settings',
						lockReason: reason,
						locked: false,
						operation: op.key,
						parent,
						purposes: [q],
						required: true,
						requirement: 'consent',
						value: switchValue(input, op.key, {
							activity: c.activity,
							by: c.grantBy === 'person' ? undefined : c.grantBy,
							purpose: q,
						}),
					});
				}
				const actors = uniqueSorted(
					consent
						.filter((c) => !c.separate && c.grantBy !== 'person')
						.map((c) => c.grantBy)
				);
				for (const actor of op.synthetic ? [] : actors) {
					push(b, {
						actor,
						disabled: reason !== undefined,
						group: parent,
						id: `step:${actor}:${op.key}@${q}`,
						kind: 'consent-step',
						layer: 'settings',
						lockReason: reason,
						locked: false,
						operation: op.key,
						parent,
						purposes: [q],
						required: true,
						requirement: 'consent',
						value: switchValue(input, ownSwitch ? op.key : syntheticKey(q), {
							by: actor,
						}),
					});
				}
			});
		}
		const value = derivePurposeSwitchValue(
			input.policy,
			q,
			rawValue,
			opControls
		);
		const control: Omit<Control, 'scope' | 'viewRevision'> = {
			group: `purpose:${q}`,
			id: `purpose:${q}`,
			kind: 'purpose-switch',
			layer: 'settings',
			locked: false,
			purposes: [q],
			required: true,
			value,
		};
		const purposePreselected =
			opControls.length > 0
				? value === 'unanswered' &&
					opControls.every((c) => c.preselected === true)
				: value === 'unanswered' && isPurposePreselected(input.policy, q);
		if (purposePreselected) {
			control.preselected = true;
		}
		push(b, control);
		for (const opControl of opControls) {
			push(b, opControl);
		}
	}
	for (const run of later) {
		run();
	}
};

const objectionControls = function objectionControls(b: Builder): void {
	const { input } = b;
	const layer =
		input.policy.settings.objectionPlacement === 'first-layer'
			? 'first'
			: 'settings';
	for (const op of siteOperations(input)) {
		if (
			!constraintsOf(input, op.key).some((c) => c.requirement === 'can-object')
		) {
			continue;
		}
		const objected = input.state.objections.some(
			(o) =>
				o.operation === op.key ||
				op.purposes.some((q) => o.operation === syntheticKey(q))
		);
		push(b, {
			group: 'objections',
			id: `object:${op.key}`,
			kind: 'objection-switch',
			layer,
			locked: false,
			operation: op.key,
			required: true,
			value: !objected,
			vendor: op.vendor,
		});
	}
};

const rightControls = function rightControls(b: Builder): void {
	const { input } = b;
	const exercised = (right: Id): boolean =>
		input.state.rights.some((r) => r.right === right) ||
		input.state.signals.some(
			(s) =>
				s.right === right &&
				s.optedBackInAt === undefined &&
				input.policy.signals.some(
					(binding) =>
						binding.activity === s.activity && binding.right === s.right
				)
		);
	const groups = new Map<string, typeof input.policy.rights>();
	for (const right of input.policy.rights) {
		const key = right.alternativeGroup ?? right.id;
		groups.set(key, [...(groups.get(key) ?? []), right]);
	}
	for (const [key, rights] of [...groups.entries()].sort(([a], [c]) =>
		compareStrings(a, c)
	)) {
		const [first] = rights;
		if (first === undefined) {
			continue;
		}
		const placement = new Set(rights.flatMap((r) => r.placement));
		push(b, {
			alternativeGroup: first.alternativeGroup,
			exercised: rights.filter((r) => exercised(r.id)).map((r) => r.id),
			group: 'rights',
			icon: first.icon,
			id: first.alternativeGroup ? `right-group:${key}` : `right:${key}`,
			kind: 'right-link',
			layer: placement.has('first-layer') ? 'first' : 'settings',
			locked: true,
			required: true,
			rights: rights.map((r) => r.id),
			titles: first.titles,
		});
	}
};

/** Typed digest of the envelope, presentation included, under the §2 rules. */
export const envelopeHash = function envelopeHash(
	env: Omit<Envelope, 'hash'> | Envelope
): Hash {
	return digest('envelope', env, { exclude: ['hash'] });
};

/**
 * `known.hash` when `known` is an envelope whose body is canonically the
 * same as `body`: the hash is a function of the body alone, so it needs no
 * other check. `null` otherwise, and the caller hashes.
 */
const knownHash = function knownHash(
	body: Omit<Envelope, 'hash'>,
	known: unknown
): Hash | null {
	if (typeof known !== 'object' || known === null) {
		return null;
	}
	const { hash, ...rest } = known as { hash?: unknown };
	return typeof hash === 'string' &&
		hash.startsWith('envelope:') &&
		sameCanonical(body, rest)
		? hash
		: null;
};

/**
 * §5 envelope. With `known`, an envelope built elsewhere from the same
 * inputs (a server render's), its hash is reused when the body built here
 * is the same, instead of hashing it again.
 */
export const envelope = function envelope(
	viewInput: GateInput & { view: ViewContext },
	known?: unknown
): Envelope {
	const input = { ...viewInput, scope: viewInput.view.scope };
	const { policy, state, view } = input;
	const { settings } = policy;
	const b: Builder = {
		controls: [],
		input,
		view,
		viewRevision: view.viewRevision ?? state.revisions[view.scope],
	};
	const layer = firstLayer(input);
	choiceControls(b, layer);
	switchControls(b);
	objectionControls(b);
	const rights: Builder = { ...b, controls: [] };
	rightControls(rights);
	// A settings link whenever anything can be turned off, a right in
	// settings included (§5).
	if (
		b.controls.some(
			(c) => c.kind !== 'accept-all' && c.kind !== 'reject-all'
		) ||
		rights.controls.some((c) => c.layer === 'settings')
	) {
		push(b, {
			group: 'primary',
			id: 'settings-link',
			kind: 'settings-link',
			layer: 'first',
			locked: false,
			required: true,
		});
	}
	b.controls.push(...rights.controls);
	if (settings.noticeAtCollection === true) {
		push(b, {
			group: 'links',
			id: NOTICE_AT_COLLECTION,
			kind: 'notice-at-collection-link',
			layer: 'first',
			locked: true,
			required: true,
		});
	}
	// A settings-link notice that discloses no site operation is never shown (§10.4).
	const shown = policy.notices.filter(
		(n) =>
			n.scope === view.scope &&
			(noticeKind(n) !== 'settings-link' || settingsLinkShown(policy, n))
	);
	// The settings link carrying the objectable notice is a required
	// persistent control, also with no first layer (§5, §10.4).
	const link = shown.find((n) => noticeKind(n) === 'settings-link');
	if (link !== undefined) {
		push(b, {
			group: 'links',
			id: 'links:settings',
			kind: 'settings-link',
			layer: 'first',
			locked: false,
			notice: { id: link.id, version: link.version },
			required: true,
		});
	}
	// A notice first layer carries an acknowledge control naming the notice
	// version shown: the first-layer notice, else the notice at collection (§5).
	const acknowledged =
		shown.find((n) => noticeKind(n) === 'first-layer') ??
		shown.find((n) => noticeKind(n) === 'notice-at-collection');
	if (layer === 'notice' && acknowledged !== undefined) {
		push(b, {
			group: 'primary',
			id: 'acknowledge',
			kind: 'acknowledge',
			layer: 'first',
			locked: false,
			notice: { id: acknowledged.id, version: acknowledged.version },
			required: true,
		});
	}
	const signalPresent =
		view.signalsPresent === true ||
		state.signals.some((s) => s.optedBackInAt === undefined);
	if (settings.signalStatus === true && signalPresent) {
		push(b, {
			group: 'links',
			id: 'signal-status',
			kind: 'signal-status',
			layer: 'first',
			locked: true,
			required: true,
		});
	}
	// Close is the site's to offer (its `presentation` entry's `close`);
	// what closing records stays the pack's (`onClose`).
	if (layer !== 'none' && policy.close) {
		push(b, {
			group: 'primary',
			id: 'close',
			kind: 'close',
			layer: 'first',
			locked: false,
			required: false,
		});
	}
	const body: Omit<Envelope, 'hash'> = {
		blocking: policy.block === true && settings.pageBlocking === 'allowed',
		container: policy.container,
		controls: b.controls,
		edgeStyle: policy.edgeStyle,
		engine: ENGINE_VERSION,
		equalProminence: settings.equalProminence === true,
		firstLayer: layer,
		languages: {
			default: settings.languageDefault ?? null,
			offer: settings.languagesOffer ?? [],
		},
		notices: uniqueSorted(
			shown
				.filter((n) => n.placement === 'persistent-link' || layer !== 'none')
				.map((n) => n.version)
		),
		onClose: settings.onClose ?? 'nothing',
		onContinue: settings.onContinue ?? 'nothing',
		rejectOnFirstLayer: settings.rejectOnFirstLayer === true,
	};
	return { ...body, hash: knownHash(body, known) ?? envelopeHash(body) };
};
