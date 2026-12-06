/**
 * Release classification (D11, §10.8 `ReleaseDiff` cases). It diffs the
 * resolved outputs of the old and new artifact for one project over the
 * partitions of both: every place in either coverage or territory table,
 * every interval boundary of either, every age cell of either's bounds
 * plus `unknown`, every joint assignment of each configured service's
 * catalogue options (and, release-wide, every catalogue entry's and
 * fixtures for the predicate partitions the changed rows read), with and
 * without GPC, and gate probes over saved grants, migrated vendor denials
 * and notice delivery. Each subject (an operation, the rights, the settings,
 * the envelope, each language's wording) is compared on facts that order
 * strictly; a change that cannot be ordered is `unproven`, and so is a
 * partition that exceeds the work budget or whose completeness cannot be
 * shown. Anything not proven non-loosening is held.
 */

import type {
	Artifact,
	CatalogueEntry,
	CompiledOperation,
	CompiledPack,
} from './artifact';
import { ageCells, artifactBoundaries, compileOperations } from './compile';
import { canonicalize, digest } from './digest';
import { DECLARED_LAYERS } from './facts';
import { gate, noticeKind, policyIndex } from './gate';
import type { Deliveries } from './gate';
import { compareDeadlineLists } from './internal/calendar';
import { compareStrings, uniqueSorted } from './internal/order';
import { activePacks } from './internal/packs';
import { activityWitnesses, isPeriodValue } from './internal/witness';
import type { WitnessRow } from './internal/witness';
import { atMostHolds, compareInstants } from './period';
import { effectiveWordingForPlace, lookupCoverage, resolve } from './resolve';
import { initialState } from './state';
import type { Grant, Refusal, SessionState, SignalRestriction } from './state';
import type {
	AgeInput,
	Bcp47,
	Clause,
	Hash,
	Id,
	Instant,
	OperationKey,
	Period,
	ProjectConfig,
	ResolvedSettings,
	ResolvedPolicy,
	Territory,
} from './types';
import { PURPOSES, syntheticKey } from './vocabulary';

/** Extra points to diff, on top of both artifacts' own partitions. */
export interface DiffUniverse {
	places?: readonly (Territory | null)[];
	instants?: readonly Instant[];
	ages?: readonly AgeInput[];
	/**
	 * Adds fixture operations for every catalogue entry at every joint option
	 * assignment, and for every predicate partition the changed rows read
	 * (D11). They describe the release, not one project's operations,
	 * so a project's own diff leaves them out (§8 case 8); the release-wide
	 * diff turns them on, and any loosening there holds the release.
	 */
	fixtures?: boolean;
	/**
	 * The work budget for enumerated partitions (option assignments,
	 * catalogue and changed-row fixtures), in operation comparisons: one
	 * operation at one place, date and age. Default `RELEASE_BUDGET`.
	 */
	budget?: number;
}

export type ReleaseClass =
	| 'unchanged'
	| 'tightening'
	| 'loosening'
	| 'unproven';

export interface ReleaseCase {
	territory: Territory | null;
	date: Instant;
	age: AgeInput;
	/** The signal state the case was found in. */
	signals: readonly 'gpc'[];
	subject:
		| `operation:${OperationKey}`
		| 'rights'
		| 'settings'
		| 'envelope'
		| `wording:${Bcp47}`;
	before: Hash;
	after: Hash;
	class: ReleaseClass;
	/**
	 * The partition the case was found in beyond place, date and age: a
	 * joint assignment of a service's catalogue options
	 * (`option:<service>/<option>=<value>,…`, `unset` when absent), a
	 * catalogue entry fixture (`catalogue:<entry>[/<options>#<trust>]`,
	 * trust `declared` or `enforced@<helper version>`) or a changed-row
	 * fixture (`fixture:<row>#<n>`). An unproven case found without
	 * comparing names what was not proven: `option:<service>#budget`,
	 * `catalogue:<entry>#budget` or `fixture:<activity>#budget` (its
	 * partitions exceed the work budget) and
	 * `fixture:<activity>#incomplete:<axis>[:<detail>]` (an axis the
	 * activity's rows read cannot be shown complete: `purpose`,
	 * `trusted:<fact>`, `declared:<fact>`, `defaults:<purpose>/<fact>`, or
	 * `interpretation:<row>`, `exception:<row>`, `raise:<row>`).
	 */
	partition?: string;
}

export interface ReleaseClassification {
	from: Hash;
	to: Hash;
	cases: readonly ReleaseCase[];
	/** True when any case is loosening or unproven. */
	held: boolean;
}

/** Combines strict changes: any looser is loosening, else any unordered is unproven. */
const combine = function combine(
	looser: boolean,
	tighter: boolean,
	unordered: boolean
): ReleaseClass {
	if (looser) {
		return 'loosening';
	}
	if (unordered) {
		return 'unproven';
	}
	return tighter ? 'tightening' : 'unchanged';
};

/** More facets restrict more: a removed facet loosens, an added one tightens. */
const classifySets = function classifySets(
	before: ReadonlySet<string>,
	after: ReadonlySet<string>
): ReleaseClass {
	const removed = [...before].some((f) => !after.has(f));
	const added = [...after].some((f) => !before.has(f));
	if (removed && added) {
		return 'unproven';
	}
	return combine(removed, added, false);
};

// ---------------------------------------------------------------------------
// Operations: constraints, right targets, signal bindings, required semantics

/** Each operation's facets, in one pass over the policy. */
const operationFacets = function operationFacets(
	policy: ResolvedPolicy
): Map<OperationKey, Set<string>> {
	const out = new Map<OperationKey, Set<string>>();
	const of = (key: OperationKey) => {
		const set = out.get(key) ?? new Set<string>();
		out.set(key, set);
		return set;
	};
	for (const c of policy.constraints) {
		const { pack: _pack, sources: _sources, ...rest } = c;
		of(c.operation).add(`constraint:${canonicalize(rest)}`);
	}
	for (const right of policy.rights) {
		for (const t of right.targets) {
			const set = of(t.operation);
			set.add(`right:${right.key}:${t.activity}:${t.purpose}`);
			for (const b of policy.signals) {
				if (b.right === right.id && b.activity === t.activity) {
					set.add(`signal:${b.handling}:${right.key}:${t.activity}`);
				}
			}
		}
	}
	const done = new Set<OperationKey>();
	for (const op of policy.operations) {
		if (!done.has(op.key)) {
			done.add(op.key);
			for (const flag of op.requires ?? []) {
				of(op.key).add(`requires:${flag}`);
			}
		}
	}
	return out;
};

// ---------------------------------------------------------------------------
// Rights: a right's definition (placement, scope, two-step lift, …)

const rightFacets = function rightFacets(policy: ResolvedPolicy): Set<string> {
	return new Set(
		policy.rights.map((r) => {
			const {
				display: _display,
				effective: _effective,
				sources: _sources,
				targets: _targets,
				...definition
			} = r;
			return canonicalize(definition);
		})
	);
};

// ---------------------------------------------------------------------------
// PolicySettings (§4): each duty compared in its own strictness order

const LEVELS: Readonly<Record<string, readonly string[]>> = {
	firstLayerFloor: ['none', 'notice', 'choice'],
	objectionPlacement: ['settings', 'first-layer'],
	onClose: ['nothing', 'refuse'],
	onContinue: ['nothing', 'refuse'],
	recordLanguage: ['optional', 'required'],
	vendors: ['none', 'named', 'choice'],
};
const FLAGS = [
	'equalProminence',
	'noticeAtCollection',
	'rejectOnFirstLayer',
	'signalStatus',
] as const;
const GPC_LEVELS = ['ignored', 'honored', 'required'];

/** Restriction atoms: a duty holding more of them is stricter. */
const dutyAtoms = function dutyAtoms(d: ResolvedSettings): Set<string> {
	const out = new Set<string>();
	const record = d as Record<string, unknown>;
	for (const [setting, order] of Object.entries(LEVELS)) {
		const value = record[setting];
		const level = typeof value === 'string' ? order.indexOf(value) : 0;
		for (let i = 1; i <= level; i += 1) {
			out.add(`${setting}>=${order[i]}`);
		}
	}
	for (const flag of FLAGS) {
		if (d[flag] === true) {
			out.add(flag);
		}
	}
	// Absent agentsGrant means needs-person (D17).
	if (d.agentsGrant !== 'allowed') {
		out.add('agentsGrant=needs-person');
	}
	// Absent pageBlocking and preselected do not allow them; only explicit 'allowed' permits.
	if (d.pageBlocking !== 'allowed') {
		out.add('pageBlocking=forbidden');
	}
	if (d.preselected !== 'allowed') {
		out.add('preselected=forbidden');
	}
	for (const field of d.recordFieldsForbidden ?? []) {
		out.add(`recordFieldsForbidden:${field}`);
	}
	for (const lang of d.languagesOffer ?? []) {
		out.add(`languagesOffer:${lang}`);
	}
	for (const { activity, handling } of d.gpc ?? []) {
		for (let i = 1; i <= GPC_LEVELS.indexOf(handling); i += 1) {
			out.add(`gpc:${activity}>=${GPC_LEVELS[i]}`);
		}
	}
	return out;
};

interface Strictness {
	looser: boolean;
	tighter: boolean;
	unordered: boolean;
}

/**
 * Period lists (D7): for maxima the earliest deadline wins, minima the
 * latest. Pairwise dominance both ways shows the lists equal; otherwise
 * the winning deadlines are compared on every calendar date, so a removed
 * period that never wins changes nothing. An absent list restricts nothing.
 */
const comparePeriods = function comparePeriods(
	before: readonly Period[],
	after: readonly Period[],
	kind: 'max' | 'min',
	out: Strictness
): void {
	if (before.length === 0 || after.length === 0) {
		out.looser ||= before.length > 0 && after.length === 0;
		out.tighter ||= before.length === 0 && after.length > 0;
		return;
	}
	if (canonicalize(before) === canonicalize(after)) {
		return;
	}
	if (![...before, ...after].every(isPeriodValue)) {
		out.unordered = true;
		return;
	}
	const noLooser = (from: readonly Period[], to: readonly Period[]) =>
		from.every((p) =>
			to.some((q) => (kind === 'max' ? atMostHolds(q, p) : atMostHolds(p, q)))
		);
	if (noLooser(before, after) && noLooser(after, before)) {
		return;
	}
	const { earlier, later } = compareDeadlineLists(
		before,
		after,
		kind === 'max' ? 'earliest' : 'latest'
	);
	const tighter = kind === 'max' ? earlier : later;
	const looser = kind === 'max' ? later : earlier;
	if (tighter && looser) {
		out.unordered = true;
	} else {
		out.tighter ||= tighter;
		out.looser ||= looser;
	}
};

/** invalidateGrantsBefore: a later instant per purpose is stricter. */
const compareInvalidation = function compareInvalidation(
	a: ResolvedSettings,
	b: ResolvedSettings,
	out: Strictness
): void {
	const before: Record<string, string> = { ...a.invalidateGrantsBefore };
	const after: Record<string, string> = { ...b.invalidateGrantsBefore };
	for (const q of uniqueSorted([
		...Object.keys(before),
		...Object.keys(after),
	])) {
		const x = before[q];
		const y = after[q];
		if (x === undefined || y === undefined) {
			out.looser ||= y === undefined;
			out.tighter ||= x === undefined;
		} else {
			const order = compareInstants(y, x);
			out.tighter ||= order > 0;
			out.looser ||= order < 0;
		}
	}
};

const classifySettings = function classifySettings(
	a: ResolvedSettings,
	b: ResolvedSettings
): ReleaseClass {
	const out: Strictness = { looser: false, tighter: false, unordered: false };
	const before = dutyAtoms(a);
	const after = dutyAtoms(b);
	out.looser ||= [...before].some((x) => !after.has(x));
	out.tighter ||= [...after].some((x) => !before.has(x));
	comparePeriods(a.consentMax ?? [], b.consentMax ?? [], 'max', out);
	comparePeriods(
		a.recordRetentionMax ?? [],
		b.recordRetentionMax ?? [],
		'max',
		out
	);
	comparePeriods(a.noticeRepeat ?? [], b.noticeRepeat ?? [], 'max', out);
	comparePeriods(a.refusalMin ?? [], b.refusalMin ?? [], 'min', out);
	comparePeriods(
		a.recordRetentionMin ?? [],
		b.recordRetentionMin ?? [],
		'min',
		out
	);
	compareInvalidation(a, b, out);
	// Values without a strictness order: any change is unproven.
	out.unordered ||=
		a.languageDefault !== b.languageDefault ||
		a.unknownAgeAs !== b.unknownAgeAs;
	return combine(out.looser, out.tighter, out.unordered);
};

// ---------------------------------------------------------------------------
// Envelope and wording (§10.8 subjects)

/** The wording slot of a right's control (`control.right:<right id>`). */
const RIGHT_SLOT_PREFIX = 'control.right:';

/** The ids of the rights either side shows at one place. */
const shownRightIds = (a: ResolvedPolicy, b: ResolvedPolicy): Set<Id> =>
	new Set([...a.rights, ...b.rights].map((r) => r.id));

/**
 * The project wording an envelope at `place` can show. A right's control
 * label (`control.right:<right id>`) belongs to that right, so it counts
 * only where either side shows the right: a title the project sets for
 * one region's right does not change the envelope of any other place. Every
 * other slot, and every right slot of a right shown at the place, stays in.
 */
const wordingShownAt = (
	artifact: Artifact,
	place: Territory | null,
	shownRights: ReadonlySet<Id>
): unknown => {
	const wording = effectiveWordingForPlace(artifact, place);
	if (wording === undefined) {
		return null;
	}
	// A language counts only with a slot the place shows, so an empty map reads
	// the same whether it started empty or lost its hidden right titles
	const kept: Record<string, Record<string, string>> = {};
	for (const [lang, slots] of Object.entries(wording)) {
		const own: Record<string, string> = {};
		for (const [slot, text] of Object.entries(slots)) {
			if (
				!slot.startsWith(RIGHT_SLOT_PREFIX) ||
				shownRights.has(slot.slice(RIGHT_SLOT_PREFIX.length))
			) {
				own[slot] = text;
			}
		}
		if (Object.keys(own).length > 0) {
			kept[lang] = own;
		}
	}
	return Object.keys(kept).length > 0 ? kept : null;
};

/** Envelope inputs with no strictness order: any change is unproven. */
const unorderedEnvelopeInputs = (
	policy: ResolvedPolicy,
	artifact: Artifact,
	place: Territory | null,
	shownRights: ReadonlySet<Id>
) => {
	const out: Record<string, unknown> = {
		adapters: policy.adapters ?? [],
		block: policy.block,
		close: policy.close,
		container: policy.container,
		edgeStyle: policy.edgeStyle,
		preselected: policy.preselected,
		templateSet: policy.templateSet,
		wording: wordingShownAt(artifact, place, shownRights),
	};
	if (policy.appearance !== undefined) {
		out.appearance = policy.appearance;
	}
	return out;
};

/** Every envelope input, for the case's before and after hashes. */
const envelopeInputs = (
	policy: ResolvedPolicy,
	artifact: Artifact,
	place: Territory | null,
	shownRights: ReadonlySet<Id>
) => ({
	...unorderedEnvelopeInputs(policy, artifact, place, shownRights),
	notices: policy.notices,
	reaskAfter: policy.reaskAfter ?? null,
	signedPermission: policy.agentOptOutRequiresSignedPermission,
});

/** `reaskAfter`: re-asking sooner is looser; never re-asking is strictest. */
const compareReask = function compareReask(
	before: Period | undefined,
	after: Period | undefined,
	out: Strictness
): void {
	if (before === undefined || after === undefined) {
		out.looser ||= before === undefined && after !== undefined;
		out.tighter ||= before !== undefined && after === undefined;
		return;
	}
	if (before === after) {
		return;
	}
	if (!isPeriodValue(before) || !isPeriodValue(after)) {
		out.unordered = true;
		return;
	}
	const sooner = atMostHolds(after, before);
	const later = atMostHolds(before, after);
	out.looser ||= sooner && !later;
	out.tighter ||= later && !sooner;
	out.unordered ||= !sooner && !later;
};

/**
 * A notice that appears tightens, one that goes loosens; a notice whose
 * version changes (wording or disclosures) has no order. Notices are keyed
 * by kind and scope (one of each per scope), so a change of the row that
 * names the notice, with the same version, is neither.
 */
const compareNotices = function compareNotices(
	a: ResolvedPolicy,
	b: ResolvedPolicy,
	out: Strictness
): void {
	const notices = (p: ResolvedPolicy) =>
		new Map(p.notices.map((n) => [`${noticeKind(n)}|${n.scope}`, n.version]));
	const was = notices(a);
	const now = notices(b);
	for (const [key, version] of was) {
		const current = now.get(key);
		out.looser ||= current === undefined;
		out.unordered ||= current !== undefined && current !== version;
	}
	out.tighter ||= [...now.keys()].some((key) => !was.has(key));
};

/**
 * Envelope inputs outside the settings: `reaskAfter`, notices and
 * `agentOptOutRequiresSignedPermission` (turning it on is loosening,
 * §10.7) order; the container, template set, project wording and adapters
 * have no strictness order, so any change is unproven.
 */
const classifyEnvelope = function classifyEnvelope(
	a: ResolvedPolicy,
	b: ResolvedPolicy,
	previous: Artifact,
	next: Artifact,
	place: Territory | null
): ReleaseClass {
	const out: Strictness = { looser: false, tighter: false, unordered: false };
	compareReask(a.reaskAfter, b.reaskAfter, out);
	compareNotices(a, b, out);
	const before = a.agentOptOutRequiresSignedPermission;
	const after = b.agentOptOutRequiresSignedPermission;
	out.looser ||= !before && after;
	out.tighter ||= before && !after;
	const shown = shownRightIds(a, b);
	out.unordered ||=
		canonicalize(unorderedEnvelopeInputs(a, previous, place, shown)) !==
		canonicalize(unorderedEnvelopeInputs(b, next, place, shown));
	return combine(out.looser, out.tighter, out.unordered);
};

/** Languages whose locked `terms` differ: legal text has no order (D15). */
const changedTerms = function changedTerms(
	a: ResolvedPolicy,
	b: ResolvedPolicy
): Bcp47[] {
	const before = a.terms ?? {};
	const after = b.terms ?? {};
	return uniqueSorted([...Object.keys(before), ...Object.keys(after)]).filter(
		(lang) =>
			canonicalize(before[lang] ?? null) !== canonicalize(after[lang] ?? null)
	);
};

// ---------------------------------------------------------------------------
// Work budget (D11)

/**
 * The default work budget, in operation comparisons: one operation resolved
 * on both sides at one place, date and age.
 */
export const RELEASE_BUDGET = 2_000_000;

/** Fixture operations compared together; the project's own ride along in each. */
const CHUNK = 256;

/** A deterministic budget: spends units only while they fit. */
const budgetOf = function budgetOf(limit: number): (units: number) => boolean {
	let spent = 0;
	return (units) => {
		if (!(spent + units <= limit)) {
			return false;
		}
		spent += units;
		return true;
	};
};

const productOf = (sizes: readonly number[]): number =>
	sizes.reduce((total, size) => total * size, 1);

interface Plan {
	/** Universe points: every operation is compared once at each. */
	points: number;
	/** The larger side's own operation count. */
	base: number;
	take: (units: number) => boolean;
	/** Records an unproven case for partitions that are not compared. */
	unproven: (subject: ReleaseCase['subject'], partition: string) => void;
}

/** One fixture operation's cost, with its share of the operations it rides with. */
const fixtureCost = (plan: Plan): number =>
	plan.points * (1 + plan.base / CHUNK);

// ---------------------------------------------------------------------------
// Partitions beyond place, date and age (D11, §10.3)

interface Variant {
	partition?: string;
	previous: Artifact;
	next: Artifact;
	/** Operations to compare; absent: every subject. */
	keys?: ReadonlySet<OperationKey>;
	/** A partition label per operation, overriding `partition`. */
	labels?: ReadonlyMap<OperationKey, string>;
}

/** Each option the given entries list, with the union of its values. */
const optionDomain = function optionDomain(
	entries: readonly (CatalogueEntry | undefined)[]
): Map<string, string[]> {
	const values = new Map<string, Set<string>>();
	for (const entry of entries) {
		for (const [name, option] of Object.entries(entry?.options ?? {})) {
			const set = values.get(name) ?? new Set<string>();
			Object.keys(option.values).forEach((v) => set.add(v));
			values.set(name, set);
		}
	}
	return new Map(
		uniqueSorted([...values.keys()]).map((name) => [
			name,
			uniqueSorted([...(values.get(name) ?? [])]),
		])
	);
};

/** An option value per option name; `null` leaves the option unset. */
type OptionAssignment = ReadonlyMap<string, string | null>;

const assignmentCount = (domain: ReadonlyMap<string, readonly string[]>) =>
	productOf([...domain.values()].map((values) => values.length + 1));

/**
 * Every joint assignment, streamed: each option at each of its values or unset (§10.3).
 *
 * @yields {OptionAssignment} Each assignment, the first option varying slowest.
 */
const optionAssignments = function* optionAssignments(
	domain: ReadonlyMap<string, readonly string[]>
): Generator<OptionAssignment> {
	const names = [...domain.keys()];
	const values = names.map((name) => [...(domain.get(name) ?? []), null]);
	const at = names.map(() => 0);
	for (;;) {
		yield new Map(
			names.map((name, i) => [name, values[i]?.[at[i] ?? 0] ?? null])
		);
		let i = names.length - 1;
		while (i >= 0 && (at[i] ?? 0) === (values[i]?.length ?? 1) - 1) {
			at[i] = 0;
			i -= 1;
		}
		if (i < 0) {
			return;
		}
		at[i] = (at[i] ?? 0) + 1;
	}
};

const assignmentLabel = (assignment: OptionAssignment): string =>
	[...assignment]
		.map(([name, value]) => `${name}=${value ?? 'unset'}`)
		.join(',');

const assignOptions = function assignOptions(
	options: Record<string, unknown> | undefined,
	assignment: OptionAssignment
): Record<string, unknown> {
	const out = Object.fromEntries(
		Object.entries(options ?? {}).filter(([k]) => !assignment.has(k))
	);
	for (const [name, value] of assignment) {
		if (value !== null) {
			out[name] = value;
		}
	}
	return out;
};

/**
 * Every joint assignment of the options of each configured catalogue
 * service, each option at each value either catalogue lists or unset
 * (§10.3, D11), comparing that service's operations. A service whose
 * assignments would exceed the budget is unproven instead.
 *
 * @yields {Variant} One variant per service and assignment.
 */
const optionVariants = function* optionVariants(
	previous: Artifact,
	next: Artifact,
	plan: Plan
): Generator<Variant> {
	const services = uniqueSorted(
		[previous, next].flatMap((art) => art.config.services.map((x) => x.id))
	);
	for (const id of services) {
		const domain = optionDomain(
			[previous, next].map((art) => {
				const service = art.config.services.find((x) => x.id === id);
				return service?.catalogue === undefined
					? undefined
					: art.catalogue.entries[service.catalogue];
			})
		);
		if (domain.size === 0) {
			continue;
		}
		if (!plan.take(assignmentCount(domain) * plan.base * plan.points)) {
			plan.unproven(`operation:${id}`, `option:${id}#budget`);
			continue;
		}
		for (const assignment of optionAssignments(domain)) {
			const withOptions = (art: Artifact): Artifact => {
				const config = {
					...art.config,
					services: art.config.services.map((x) =>
						x.id === id
							? { ...x, options: assignOptions(x.options, assignment) }
							: x
					),
				};
				return {
					...art,
					config,
					operations: compileOperations(
						config,
						art.catalogue,
						art.codeConfig ?? undefined
					),
				};
			};
			const variant = {
				next: withOptions(next),
				previous: withOptions(previous),
			};
			yield {
				...variant,
				keys: new Set(
					[variant.previous, variant.next].flatMap((art) =>
						art.operations.filter((o) => o.service === id).map((o) => o.key)
					)
				),
				partition: `option:${id}/${assignmentLabel(assignment)}`,
			};
		}
	}
};

/** Operations one fixture adds to each side, under one partition label. */
interface FixtureGroup {
	label: string;
	previous: readonly CompiledOperation[];
	next: readonly CompiledOperation[];
}

/**
 * Release-wide operations for every catalogue entry in either artifact
 * (D11), at every joint option assignment, built without a helper and by
 * each helper version either side's options list in `enforcedBy` (D3).
 * Each side declares every sub-operation either side lists, so one its
 * entry lacks is custom there. An artifact without the entry has no such
 * operation. An entry whose fixtures would exceed the budget is unproven.
 *
 * @yields {FixtureGroup} One group per entry, assignment and helper version.
 */
const catalogueFixtures = function* catalogueFixtures(
	previous: Artifact,
	next: Artifact,
	plan: Plan
): Generator<FixtureGroup> {
	const ids = uniqueSorted(
		[previous, next].flatMap((art) => Object.keys(art.catalogue.entries))
	);
	let n = 0;
	for (const id of ids) {
		const entries = [previous, next].map((art) => art.catalogue.entries[id]);
		const domain = optionDomain(entries);
		const operations = uniqueSorted(
			entries.flatMap((e) => Object.keys(e?.operations ?? {}))
		);
		const helpers = [
			undefined,
			...uniqueSorted(
				entries.flatMap((e) =>
					Object.values(e?.options ?? {}).flatMap((o) => o.enforcedBy ?? [])
				)
			),
		];
		const count =
			assignmentCount(domain) * helpers.length * (operations.length + 1);
		if (!plan.take(count * fixtureCost(plan))) {
			plan.unproven(`operation:${id}`, `catalogue:${id}#budget`);
			continue;
		}
		for (const assignment of optionAssignments(domain)) {
			for (const helper of helpers) {
				const service = `fixture-catalogue-${n}`;
				n += 1;
				const trust = helper === undefined ? 'declared' : `enforced@${helper}`;
				const group = {
					label:
						domain.size === 0
							? `catalogue:${id}`
							: `catalogue:${id}/${assignmentLabel(assignment)}#${trust}`,
					next: [] as CompiledOperation[],
					previous: [] as CompiledOperation[],
				};
				for (const side of ['previous', 'next'] as const) {
					const art = side === 'previous' ? previous : next;
					const entry = art.catalogue.entries[id];
					if (entry === undefined) {
						continue;
					}
					const config = {
						...art.config,
						services: [
							{
								catalogue: id,
								id: service,
								operations: operations.map((op) => ({
									id: op,
									purpose: entry.purpose,
								})),
								options: assignOptions(undefined, assignment),
								purpose: entry.purpose,
								vendor: entry.vendor,
							},
						],
					};
					const code =
						helper === undefined
							? undefined
							: {
									helpers: {
										[service]: { subpath: 'fixture', version: helper },
									},
								};
					group[side].push(...compileOperations(config, art.catalogue, code));
				}
				yield group;
			}
		}
	}
};

interface PackRow {
	pack: Id;
	id: string;
	content: string;
	/** The activity the row is about. */
	activity: string;
	/** Clauses the row itself reads (empty for an activity rule). */
	when: readonly Clause[];
	kind: 'interpretation' | 'rule' | 'exception' | 'raise';
}

const packRows = function packRows(
	packs: Readonly<Record<string, CompiledPack>>
): PackRow[] {
	const out: PackRow[] = [];
	for (const pack of Object.values(packs)) {
		for (const i of pack.interpretations) {
			out.push({
				activity: i.activity,
				content: canonicalize(i),
				id: i.id,
				kind: 'interpretation',
				pack: pack.id,
				when: i.when,
			});
		}
		for (const rule of pack.rules) {
			const { exceptions, raises, ...own } = rule;
			// A nested row's content names its rule and activity, so one that
			// moves changes on both sides and both activities are enumerated.
			const parent = { activity: rule.activity, rule: rule.id };
			out.push({
				activity: rule.activity,
				content: canonicalize(own),
				id: rule.id,
				kind: 'rule',
				pack: pack.id,
				when: [],
			});
			for (const e of exceptions) {
				out.push({
					activity: rule.activity,
					content: canonicalize({ parent, row: e }),
					id: e.id,
					kind: 'exception',
					pack: pack.id,
					when: e.when,
				});
			}
			for (const r of raises) {
				out.push({
					activity: rule.activity,
					content: canonicalize({ parent, row: r }),
					id: r.id,
					kind: 'raise',
					pack: pack.id,
					when:
						r.dataCategories === undefined
							? []
							: [{ fact: 'dataCategories', intersects: r.dataCategories }],
				});
			}
		}
	}
	return out;
};

/** What places a pack's rows: its window and places and the coverage naming it. */
const applicability = function applicability(art: Artifact, id: Id): string {
	const pack = art.packs[id];
	const coverage = Object.keys(art.coverage)
		.sort(compareStrings)
		.filter((t) => (art.coverage[t] ?? []).some((e) => e.packs.includes(id)))
		.map((t) => [t, art.coverage[t]]);
	return canonicalize({
		appliesTo: pack?.appliesTo ?? null,
		coverage,
		effective: pack?.effective ?? null,
	});
};

interface Points {
	places: readonly (Territory | null)[];
	instants: readonly Instant[];
}

/**
 * Packs in force on one side but not the other at some place and
 * boundary (D6): coverage, territory parents, fallback and windows all
 * decide this, and between boundaries it does not change.
 */
const packsInForceChanged = function packsInForceChanged(
	previous: Artifact,
	next: Artifact,
	points: Points
): Set<Id> {
	const out = new Set<Id>();
	const inForce = (art: Artifact, place: Territory | null, at: Instant) =>
		new Set(
			activePacks(art, lookupCoverage(art, place, at).packs, at).map(
				(p) => p.id
			)
		);
	for (const at of points.instants) {
		for (const place of points.places) {
			const a = inForce(previous, place, at);
			const b = inForce(next, place, at);
			for (const id of [...a, ...b]) {
				if (a.has(id) !== b.has(id)) {
					out.add(id);
				}
			}
		}
	}
	return out;
};

/** Facts whose value in some purpose's defaults differs between the artifacts. */
const changedDefaults = function changedDefaults(
	previous: Artifact,
	next: Artifact
): Set<string> {
	const out = new Set<string>();
	for (const q of PURPOSES) {
		const a = (previous.purposeDefaults[q] ?? {}) as Record<string, unknown>;
		const b = (next.purposeDefaults[q] ?? {}) as Record<string, unknown>;
		for (const fact of uniqueSorted([...Object.keys(a), ...Object.keys(b)])) {
			if (canonicalize(a[fact] ?? null) !== canonicalize(b[fact] ?? null)) {
				out.add(fact);
			}
		}
	}
	return out;
};

/**
 * Fixture operations for every predicate partition the changed rows read
 * (D11). A row is changed when its content differs within its pack, or
 * its pack's window, places or coverage differ, or its pack is in force on
 * one side but not the other at some place and boundary, or it is an
 * interpretation or raise reading a fact whose purpose default differs. An activity's
 * outcome for an operation depends only on the purpose and the truth of
 * each of its rows, so for each activity a changed row is about, every
 * reachable combination of the purpose and the truths of every row about
 * it in either artifact gets one operation, over trusted values, every
 * declared layer and each side's purpose defaults (`activityWitnesses`).
 * An activity whose combinations exceed the budget, or with an axis that
 * cannot be shown complete, is unproven.
 *
 * @yields {FixtureGroup} One single-operation group per combination.
 */
const rowFixtures = function* rowFixtures(
	previous: Artifact,
	next: Artifact,
	plan: Plan,
	points: Points
): Generator<FixtureGroup> {
	const before = packRows(previous.packs);
	const after = packRows(next.packs);
	// One id may name equal rows under several activities of a pack.
	const rowKey = (r: PackRow) =>
		`${r.pack}\u0000${r.activity}\u0000${r.kind}:${r.id}`;
	const content = (rows: PackRow[]) =>
		new Map(rows.map((r) => [rowKey(r), r.content]));
	const a = content(before);
	const b = content(after);
	const moved = packsInForceChanged(previous, next, points);
	for (const id of uniqueSorted([
		...Object.keys(previous.packs),
		...Object.keys(next.packs),
	])) {
		if (applicability(previous, id) !== applicability(next, id)) {
			moved.add(id);
		}
	}
	const defaults = changedDefaults(previous, next);
	const changed = [...before, ...after].filter(
		(r) =>
			moved.has(r.pack) ||
			a.get(rowKey(r)) !== b.get(rowKey(r)) ||
			(r.kind !== 'exception' && r.when.some((c) => defaults.has(c.fact)))
	);
	const seen = new Set<string>();
	let n = 0;
	for (const activity of uniqueSorted(changed.map((r) => r.activity))) {
		const rows: WitnessRow[] = [
			...before.map((r) => ({ r, side: 'previous' as const })),
			...after.map((r) => ({ r, side: 'next' as const })),
		].flatMap(({ r, side }) =>
			r.activity !== activity || r.kind === 'rule' || r.when.length === 0
				? []
				: [{ id: r.id, kind: r.kind, side, when: r.when }]
		);
		const subject = `operation:fixture:${activity}` as const;
		const found = activityWitnesses(
			rows,
			{ next: next.purposeDefaults, previous: previous.purposeDefaults },
			plan.take
		);
		for (const gap of found.incomplete) {
			plan.unproven(subject, `fixture:${activity}#incomplete:${gap}`);
		}
		const { witnesses } = found;
		if (
			witnesses === null ||
			!plan.take(witnesses.length * fixtureCost(plan))
		) {
			plan.unproven(subject, `fixture:${activity}#budget`);
			continue;
		}
		const [row] = uniqueSorted(
			changed.filter((r) => r.activity === activity).map((r) => r.id)
		);
		for (const witness of witnesses) {
			const key = canonicalize(witness);
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			const declared = Object.fromEntries(
				DECLARED_LAYERS.map((field, i) => [field, witness.declared[i] ?? {}])
			) as Pick<CompiledOperation, (typeof DECLARED_LAYERS)[number]>;
			const op: CompiledOperation = {
				...declared,
				alsoServes: [],
				catalogue: witness.trusted,
				custom: false,
				enforcedOptions: {},
				key: `fixture-${n}`,
				operation: null,
				purpose: witness.purpose,
				service: `fixture-${n}`,
				vendor: 'fixture',
			};
			yield {
				label: `fixture:${row ?? activity}#${n}`,
				next: [op],
				previous: [op],
			};
			n += 1;
		}
	}
};

/**
 * Fixture groups in variants of about `CHUNK` operations over the project's own.
 *
 * @yields {Variant} Each variant, comparing only its fixture operations.
 */
const chunked = function* chunked(
	previous: Artifact,
	next: Artifact,
	groups: Iterable<FixtureGroup>
): Generator<Variant> {
	let batch: FixtureGroup[] = [];
	let size = 0;
	const variant = (): Variant => {
		const labels = new Map<OperationKey, string>();
		for (const group of batch) {
			for (const op of [...group.previous, ...group.next]) {
				labels.set(op.key, group.label);
			}
		}
		const withFixtures = (
			art: Artifact,
			side: 'previous' | 'next'
		): Artifact => ({
			...art,
			operations: [...art.operations, ...batch.flatMap((g) => g[side])],
		});
		return {
			keys: new Set(labels.keys()),
			labels,
			next: withFixtures(next, 'next'),
			previous: withFixtures(previous, 'previous'),
		};
	};
	for (const group of groups) {
		batch.push(group);
		size += Math.max(group.previous.length, group.next.length);
		if (size >= CHUNK) {
			yield variant();
			batch = [];
			size = 0;
		}
	}
	if (batch.length > 0) {
		yield variant();
	}
};

/**
 * The release-wide variants: changed-row and catalogue fixtures (D11).
 *
 * @yields {Variant} Each fixture variant.
 */
const fixtureVariants = function* fixtureVariants(
	previous: Artifact,
	next: Artifact,
	plan: Plan,
	points: Points
): Generator<Variant> {
	yield* chunked(previous, next, rowFixtures(previous, next, plan, points));
	yield* chunked(previous, next, catalogueFixtures(previous, next, plan));
};

// ---------------------------------------------------------------------------
// Gate probes

interface Probe {
	signals: readonly 'gpc'[];
	state: SessionState;
	delivered: Deliveries;
}

/** A restriction for every GPC binding of either side. */
const signalProbes = function signalProbes(
	a: ResolvedPolicy,
	b: ResolvedPolicy,
	at: Instant
): SignalRestriction[] {
	return [...a.signals, ...b.signals].map((binding, i) => ({
		activity: binding.activity,
		firstSeenAt: at,
		requestId: `probe-signal-${i}`,
		right: binding.right,
		scope: 'device',
		seq: i + 1,
		signal: 'gpc',
	}));
};

/**
 * Saved states that exercise `key`'s gate: nothing; every grant that can
 * cover it (person and guardian, of the operation and of each purpose its
 * constraints name, ordinary and separate); those grants with a later
 * migrated denial of the operation and of those purposes; each with and
 * without every GPC binding, and with every notice delivered or none.
 * Grants and refusals of other operations never reach this gate.
 */
const probesFor = function probesFor(
	a: ResolvedPolicy,
	b: ResolvedPolicy,
	at: Instant,
	key: OperationKey,
	context: {
		keys: ReadonlySet<OperationKey>;
		notices: Readonly<Record<Hash, Instant>>;
		signals: readonly SignalRestriction[];
	}
): Probe[] {
	const constraints = [
		...(policyIndex(a).constraints.get(key) ?? []),
		...(policyIndex(b).constraints.get(key) ?? []),
	];
	const purposes = uniqueSorted(
		constraints.map((c) => syntheticKey(c.purpose))
	);
	let seq = context.signals.length;
	const grant = (
		target: OperationKey,
		by: Grant['by'],
		extra: Partial<Grant> = {}
	): Grant => {
		seq += 1;
		return {
			at,
			by,
			requestId: 'probe',
			scope: 'device',
			seq,
			target,
			...extra,
		};
	};
	const grants: Grant[] = [];
	for (const by of ['subject', 'guardian'] as const) {
		grants.push(grant(key, by));
		for (const c of constraints) {
			if (c.separate) {
				grants.push(
					grant(key, by, { activity: c.activity, purpose: c.purpose })
				);
			}
		}
		for (const target of purposes) {
			grants.push(grant(target, by));
		}
	}
	const denials: Refusal[] = uniqueSorted([
		key,
		...purposes.filter((p) => context.keys.has(p)),
	]).map((target) => {
		seq += 1;
		return {
			at,
			migrated: true,
			requestId: 'probe-denial',
			scope: 'device',
			seq,
			target,
		};
	});
	const empty = initialState();
	const states: SessionState[] = [
		empty,
		{ ...empty, grants },
		{ ...empty, grants, refusals: denials },
	];
	const all: Deliveries = {
		notices: context.notices,
		objectionRoutes: [key],
	};
	const none: Deliveries = { notices: {}, objectionRoutes: [] };
	const out: Probe[] = [];
	for (const state of states) {
		for (const delivered of [all, none]) {
			out.push({ delivered, signals: [], state });
			out.push({
				delivered,
				signals: ['gpc'],
				state: { ...state, signals: context.signals },
			});
		}
	}
	return out;
};

// ---------------------------------------------------------------------------
// Entry

const sortedDigest = (facets: Iterable<string>): Hash =>
	digest('policy', [...facets].sort(compareStrings));

const universeOf = function universeOf(
	previous: Artifact,
	next: Artifact,
	extra: DiffUniverse
): {
	places: (Territory | null)[];
	instants: Instant[];
	ages: AgeInput[];
} {
	const places = uniqueSorted(
		[previous, next].flatMap((art) => [
			...Object.keys(art.coverage),
			...Object.keys(art.territories.parents),
			...(art.config.adapters ?? [])
				.flatMap((a) => a.where ?? [])
				.filter((t): t is Territory => t !== 'world'),
			...(art.config.presentation ?? [])
				.flatMap((p) => p.where ?? [])
				.filter((t): t is Territory => t !== 'world'),
			...(art.config.wordingOverrides ?? [])
				.flatMap((w) => w.where ?? [])
				.filter((t): t is Territory => t !== 'world'),
		])
	);
	const extraPlaces = (extra.places ?? []).filter(
		(p): p is Territory => p !== null
	);
	const instants = new Set([
		...artifactBoundaries(previous),
		...artifactBoundaries(next),
		...(extra.instants ?? []),
	]);
	const ages = new Map<string, AgeInput>();
	for (const age of [
		...ageCells([...previous.ageBounds, ...next.ageBounds]),
		...(extra.ages ?? []),
	]) {
		ages.set(canonicalize(age), age);
	}
	return {
		ages: [...ages.values()],
		instants: [...instants].sort(compareInstants),
		places: [null, ...uniqueSorted([...places, ...extraPlaces])],
	};
};

/** Compares one variant's resolved outputs at one place, date and age. */
const compareAt = function compareAt(
	variant: Variant,
	at: { age: AgeInput; date: Instant; territory: Territory | null },
	cases: ReleaseCase[]
): void {
	const { age, date, territory } = at;
	const input = { age, at: date, place: territory };
	const a = resolve(variant.previous, input);
	const b = resolve(variant.next, input);
	const push = (
		subject: ReleaseCase['subject'],
		kind: ReleaseClass,
		before: Hash,
		after: Hash,
		extra: { signals?: readonly 'gpc'[]; partition?: string } = {}
	) => {
		if (kind === 'unchanged') {
			return;
		}
		const found: ReleaseCase = {
			...at,
			after,
			before,
			class: kind,
			signals: extra.signals ?? [],
			subject,
		};
		const partition = extra.partition ?? variant.partition;
		if (partition !== undefined) {
			found.partition = partition;
		}
		cases.push(found);
	};
	if (variant.keys === undefined) {
		push(
			'settings',
			classifySettings(a.settings, b.settings),
			digest('policy', a.settings),
			digest('policy', b.settings)
		);
		const rightsBefore = rightFacets(a);
		const rightsAfter = rightFacets(b);
		push(
			'rights',
			classifySets(rightsBefore, rightsAfter),
			sortedDigest(rightsBefore),
			sortedDigest(rightsAfter)
		);
		push(
			'envelope',
			classifyEnvelope(a, b, variant.previous, variant.next, territory),
			digest(
				'policy',
				envelopeInputs(a, variant.previous, territory, shownRightIds(a, b))
			),
			digest(
				'policy',
				envelopeInputs(b, variant.next, territory, shownRightIds(a, b))
			)
		);
		for (const lang of changedTerms(a, b)) {
			push(
				`wording:${lang}`,
				'unproven',
				digest('policy', a.terms?.[lang] ?? null),
				digest('policy', b.terms?.[lang] ?? null)
			);
		}
	}
	const facetsBefore = operationFacets(a);
	const facetsAfter = operationFacets(b);
	const all = new Set([...a.operations, ...b.operations].map((o) => o.key));
	const context = {
		keys: all,
		notices: Object.fromEntries(
			[...a.notices, ...b.notices].map((n) => [n.version, date])
		),
		signals: signalProbes(a, b, date),
	};
	const keys = uniqueSorted(
		[...all].filter((k) => variant.keys === undefined || variant.keys.has(k))
	);
	for (const key of keys) {
		const partition = variant.labels?.get(key);
		const before = facetsBefore.get(key) ?? new Set<string>();
		const after = facetsAfter.get(key) ?? new Set<string>();
		const kind = classifySets(before, after);
		if (kind !== 'unchanged') {
			push(
				`operation:${key}`,
				kind,
				sortedDigest(before),
				sortedDigest(after),
				{
					partition,
				}
			);
		}
		// An operation the old artifact lacks had no gate to loosen.
		if (!policyIndex(a).operations.has(key)) {
			continue;
		}
		const checks = probesFor(a, b, date, key, context);
		for (const signals of [[], ['gpc']] as const) {
			const outcomes = checks
				.filter((p) => p.signals.length === signals.length)
				.map((p) => {
					const gateInput = {
						at: date,
						delivered: p.delivered,
						state: p.state,
					};
					return [
						gate(key, { ...gateInput, policy: a }).open,
						gate(key, { ...gateInput, policy: b }).open,
					] as const;
				});
			const opened = outcomes.some(([x, y]) => !x && y);
			if (opened && (kind !== 'loosening' || signals.length > 0)) {
				push(
					`operation:${key}`,
					'loosening',
					sortedDigest(outcomes.map(([x]) => String(x))),
					sortedDigest(outcomes.map(([, y]) => String(y))),
					{ partition, signals }
				);
			}
		}
	}
};

/**
 * D11: classifies a release for one project over both artifacts'
 * partitions (plus any extra points given) and holds it unless every case
 * is unchanged or tightening. Enumerated partitions (option assignments,
 * catalogue and changed-row fixtures) are paid for from the work budget
 * before they are built; those that do not fit are unproven.
 */
export const classifyRelease = function classifyRelease(
	previous: Artifact,
	next: Artifact,
	universe: DiffUniverse = {}
): ReleaseClassification {
	const { places, instants, ages } = universeOf(previous, next, universe);
	const cases: ReleaseCase[] = [];
	const plan: Plan = {
		base: Math.max(previous.operations.length, next.operations.length, 1),
		points: places.length * instants.length * ages.length,
		take: budgetOf(universe.budget ?? RELEASE_BUDGET),
		unproven: (subject, partition) => {
			cases.push({
				after: next.digest,
				age: ages[0] ?? 'unknown',
				before: previous.digest,
				class: 'unproven',
				date: instants[0] ?? '1970-01-01T00:00:00Z',
				partition,
				signals: [],
				subject,
				territory: null,
			});
		},
	};
	const groups: Iterable<Variant>[] = [
		[{ next, previous }],
		optionVariants(previous, next, plan),
	];
	if (universe.fixtures === true) {
		groups.push(fixtureVariants(previous, next, plan, { instants, places }));
	}
	for (const group of groups) {
		for (const variant of group) {
			for (const date of instants) {
				for (const territory of places) {
					for (const age of ages) {
						compareAt(variant, { age, date, territory }, cases);
					}
				}
			}
		}
	}
	return {
		cases,
		from: previous.digest,
		held: cases.some((c) => c.class === 'loosening' || c.class === 'unproven'),
		to: next.digest,
	};
};

// ---------------------------------------------------------------------------
// Config approvals (§10.7, §10.9, §10.14; impl/api.md §2.4, §2.5)

/** The approval request a loosening config field opens. */
export type ConfigApprovalKind =
	| 'fallback-notice-only'
	| 'fallback-none'
	| 'agent-signed-permission';

/**
 * The whole `fallback`, approval fields included; under `'none'` an absent
 * `unknownLocation` is `'withhold'` (D25), the only difference that is no
 * change (api.md §2.4 step 1).
 */
const fallbackChoice = (config: ProjectConfig | null): string | null => {
	const fallback = config?.fallback;
	if (fallback === undefined) {
		return null;
	}
	return canonicalize(
		fallback.mode === 'none'
			? { ...fallback, unknownLocation: fallback.unknownLocation ?? 'withhold' }
			: fallback
	);
};

const agentChoice = (config: ProjectConfig | null): string | null => {
	const approval = config?.agentOptOutRequiresSignedPermission;
	return approval === undefined ? null : canonicalize(approval);
};

/**
 * The approvals a config save needs over the current head (null when there
 * is none): adding or changing `fallback` (its approval fields and a change
 * of `unknownLocation` alone included) opens `fallback-notice-only` or
 * `fallback-none` by the saved mode; turning on or changing
 * `agentOptOutRequiresSignedPermission` opens `agent-signed-permission`.
 * Removing either needs none.
 */
export const configApprovals = function configApprovals(
	head: ProjectConfig | null,
	body: ProjectConfig
): ConfigApprovalKind[] {
	const out: ConfigApprovalKind[] = [];
	if (
		body.fallback !== undefined &&
		fallbackChoice(head) !== fallbackChoice(body)
	) {
		out.push(
			body.fallback.mode === 'none' ? 'fallback-none' : 'fallback-notice-only'
		);
	}
	if (
		body.agentOptOutRequiresSignedPermission !== undefined &&
		agentChoice(head) !== agentChoice(body)
	) {
		out.push('agent-signed-permission');
	}
	return out;
};
