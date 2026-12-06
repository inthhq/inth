/**
 * `consent_act`: run an agent's steps against the kernel, in order, and
 * stop at the first that fails.
 *
 * The policy (agent-bridge plan, "Default policy"):
 *
 * - Refusing, withdrawing, opting out of sale and acknowledging a notice
 *   go through, recorded with `actor: 'agent'`. They leave the person's
 *   data alone, and GDPR Art. 7(3) wants refusal as easy as consent.
 * - Granting needs the person (GDPR Art. 4(11), 7(1)). Without the site's
 *   `allow` callback the grant is handed off: the dialog opens with the
 *   choice ready and the person presses Save. With it, the site asks the
 *   person in its own UI and the record says the agent prepared it.
 * - A step never re-confirms a grant the person made: values already on
 *   are left out of what the agent records.
 *
 * Every step calls the kernel, not the DOM, so it works whether a surface
 * is on screen or not.
 *
 * @packageDocumentation
 */

import type {
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	SaveUISource,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { resolveOptOutState } from '../libs/opt-out-state.model';
import { listedVendors } from '../libs/vendor-listing';
import { isVendorDenied } from '../modules/vendor-denial';
import { WHEN_ENGINE } from '../runtime/stand-in-kernel';
import { hasConsentUI, showConsentSurface } from '../surface-actions/rules';
import {
	saveConsentSurface,
	settleSurface,
} from '../surface-actions/save-consent-surface';
import { getSurfaceSession } from '../surface-session/session';
import { pressSaleRight } from '../surface-session/surface-commands.model';
import { resolveSaleRight } from '../surface-session/surface-rights.model';
import { ERRORS, listWords, personQuestion } from './errors.model';
import {
	getConsentHandoff,
	setConsentHandoff,
	whenDraftShown,
} from './handoff.store';
import {
	applyIABValue,
	authorityHolds,
	authorityObjects,
	authorityRefusesAll,
	iabControls,
	iabTargets,
	iabValue,
	isIABPolicy,
	objectIAB,
	revertUnsavedGrants,
	saveIAB,
	whenIABDialogShown,
} from './iab';
import type { IABTarget } from './iab';
import {
	CATEGORY_ALIASES,
	fold,
	readSwitch,
	resolveName,
} from './resolve.model';
import type { Named } from './resolve.model';
import {
	agentAsk,
	agentCategories,
	agentCategoryNames,
	agentSale,
	agentSurface,
	categoryLabel,
	isUSRegime,
} from './snapshot.model';
import type {
	ConsentAgentActInput,
	ConsentAgentActResult,
	ConsentAgentGrant,
	ConsentAgentOptions,
	ConsentAgentStep,
} from './types';

/** How long a hand-off waits for the dialog to show the staged choice. */
const DIALOG_WAIT = 3000;

/** Default time an `allow` callback may take: five minutes. */
export const DEFAULT_ALLOW_TIMEOUT = 300_000;

const ACTIONS = [
	'refuse',
	'set',
	'save',
	'allow',
	'optOut',
	'dismiss',
	'open',
	'close',
	'later',
	'object',
] as const;

/** The most arguments each action takes, and a step that uses them. */
const ARGS: Readonly<
	Record<
		(typeof ACTIONS)[number],
		{ readonly most: number; readonly sample: unknown[] }
	>
> = {
	allow: { most: 0, sample: [] },
	close: { most: 0, sample: [] },
	dismiss: { most: 0, sample: [] },
	later: { most: 0, sample: [] },
	object: { most: 1, sample: ['purpose 2'] },
	open: { most: 0, sample: [] },
	optOut: { most: 0, sample: [] },
	refuse: { most: 0, sample: [] },
	save: { most: 0, sample: [] },
	set: { most: 2, sample: ['Marketing', false] },
};

/** Steps that change consent, refused while a hand-off waits. */
const RECORDING: ReadonlySet<string> = new Set([
	'refuse',
	'set',
	'save',
	'allow',
	'optOut',
	'dismiss',
	'later',
	'object',
]);

/** Values the agent set in this call and has not recorded yet. */
interface Edit {
	readonly categories: Map<AllConsentNames, boolean>;
	readonly vendors: Map<string, boolean>;
	/** IAB purposes, special features and vendors, by target key. */
	readonly iab: Map<string, { target: IABTarget; value: boolean }>;
}

const isEmpty = (edit: Edit): boolean =>
	edit.categories.size === 0 && edit.vendors.size === 0 && edit.iab.size === 0;

const clear = (edit: Edit): void => {
	edit.categories.clear();
	edit.vendors.clear();
	edit.iab.clear();
};

/** What a step or a save did. */
type Outcome =
	| { readonly ok: true; readonly recorded?: boolean }
	| {
			readonly ok: false;
			readonly message: string;
			readonly needsPerson?: string;
			readonly handedOff?: true;
			readonly askPerson?: string;
			/** Refusals in the same save were recorded before it stopped. */
			readonly recorded?: boolean;
	  };

/** How this call reached the tools. */
export interface ConsentAgentRun {
	/**
	 * The site's own assistant called the tools directly, so the site's
	 * `allow` may ask the person for a grant. A browser's agent (WebMCP)
	 * never gets it: its grants always go to the dialog.
	 */
	readonly trusted: boolean;
	/** Aborts a step waiting on the person. */
	readonly signal?: AbortSignal;
}

const OK: Outcome = { ok: true };
const RECORDED: Outcome = { ok: true, recorded: true };
const fail = (message: string): Outcome => ({ message, ok: false });
/** A failure after refusals in the same save were recorded, or not. */
const failAfter = (message: string, recorded: boolean): Outcome => ({
	message: recorded ? `${message} ${ERRORS.refusalsSaved()}` : message,
	ok: false,
	recorded,
});

interface SiteTarget extends Named<'category' | 'vendor'> {
	readonly fixed?: boolean;
}

type Target = SiteTarget | IABTarget;

const isIABTarget = (target: Target): target is IABTarget =>
	target.kind === 'purpose' ||
	target.kind === 'feature' ||
	target.kind === 'iab-vendor';

/** The categories a step can name. */
const categoryTargets = function categoryTargets(
	snapshot: ConsentSnapshot
): SiteTarget[] {
	return agentCategoryNames(snapshot).map((name) => ({
		aliases: CATEGORY_ALIASES[name],
		key: name,
		kind: 'category' as const,
		label: categoryLabel(snapshot, name),
	}));
};

/** Everything a `set` step can name. */
const targetsOf = function targetsOf(snapshot: ConsentSnapshot): Target[] {
	const targets: Target[] = categoryTargets(snapshot);
	if (isIABPolicy(snapshot)) {
		// Categories follow their purposes under TCF: naming one gets the
		// message that says so, not a clash with a purpose or vendor.
		return iabTargets(snapshot);
	}
	for (const vendor of listedVendors(snapshot.vendors?.declared ?? [])) {
		targets.push({
			fixed: vendor.disabled === true,
			key: vendor.id,
			kind: 'vendor',
			label: vendor.name ?? vendor.id,
		});
	}
	return targets;
};

/** The surface a save is attributed to. */
const sourceOf = function sourceOf(snapshot: ConsentSnapshot): SaveUISource {
	return snapshot.activeUI ?? 'none';
};

const isOn = function isOn(
	snapshot: ConsentSnapshot,
	category: AllConsentNames
): boolean {
	return category === 'necessary' || snapshot.effectivePermissions[category];
};

/** What the edit switches on that is off now. */
const grantsIn = function grantsIn(
	snapshot: ConsentSnapshot,
	edit: Edit
): ConsentAgentGrant | null {
	const categories: AllConsentNames[] = [];
	for (const [category, value] of edit.categories) {
		if (value && !isOn(snapshot, category)) {
			categories.push(category);
		}
	}
	const vendors: string[] = [];
	for (const [vendor, value] of edit.vendors) {
		if (value && isVendorDenied(snapshot, vendor)) {
			vendors.push(vendor);
		}
	}
	const iab: NonNullable<ConsentAgentGrant['iab']>[number][] = [];
	for (const { target, value } of edit.iab.values()) {
		if (value && !iabValue(snapshot, target)) {
			iab.push({
				id: target.id,
				kind: target.kind === 'iab-vendor' ? 'vendor' : target.kind,
				name: target.label,
			});
		}
	}
	if (categories.length === 0 && vendors.length === 0 && iab.length === 0) {
		return null;
	}
	const declared = snapshot.vendors?.declared ?? [];
	const names = [
		...categories.map((category) => categoryLabel(snapshot, category)),
		...vendors.map(
			(id) => declared.find((vendor) => vendor.id === id)?.name ?? id
		),
		...iab.map(({ name }) => name),
	];
	const shown =
		names.length > 5
			? [...names.slice(0, 4), `${names.length - 4} more`]
			: names;
	return {
		categories,
		...(iab.length > 0 && { iab }),
		need: `Turn on ${listWords(shown)}`,
		vendors,
	};
};

/**
 * The records a grant decision rests on. An approval stands only while
 * none of them changed: a refusal, opt-out or save recorded meanwhile
 * means the person decided on something that is no longer the state.
 */
const recordsOf = function recordsOf(snapshot: ConsentSnapshot) {
	return [
		snapshot.explicitChoice,
		snapshot.vendorChoice,
		snapshot.optOut,
		snapshot.iab?.authority ?? null,
		// A policy that changed model or choice, or an app taking consent over.
		snapshot.model,
		snapshot.evaluationPolicy.choice.fingerprint,
		snapshot.externalPermissions ?? null,
		// Another person signed in: the approval was someone else's.
		snapshot.user?.externalId ?? null,
		snapshot.user?.externalIdType ?? null,
		snapshot.user?.identityProvider ?? null,
		snapshot.subject?.subjectId ?? null,
	];
};

/** Whether the saved TC choice is still in force, not past its expiry. */
const authorityInForce = function authorityInForce(
	snapshot: ConsentSnapshot
): boolean {
	const authority = snapshot.iab?.authority;
	return Boolean(authority && authority.expiresAt > Date.now());
};

const recordsChanged = function recordsChanged(
	before: readonly unknown[],
	after: ConsentSnapshot
): boolean {
	return recordsOf(after).some((value, index) => value !== before[index]);
};

/** Ask the site's `allow` callback, within the timeout. */
export const askPerson = async function askPerson(
	options: ConsentAgentOptions,
	grant: ConsentAgentGrant,
	signal?: AbortSignal
): Promise<'yes' | 'no' | 'timeout'> {
	const { allow } = options;
	if (!allow || signal?.aborted) {
		return 'no';
	}
	const controller = new AbortController();
	signal?.addEventListener('abort', () => controller.abort(), { once: true });
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timedOut = new Promise<'timeout'>((resolve) => {
		timer = setTimeout(() => {
			resolve('timeout');
			controller.abort();
		}, options.timeout ?? DEFAULT_ALLOW_TIMEOUT);
	});
	const answered = (async () => {
		const approved = await allow(grant, { signal: controller.signal });
		return approved === true ? ('yes' as const) : ('no' as const);
	})();
	try {
		const cancelled = new Promise<'no'>((resolve) => {
			controller.signal.addEventListener('abort', () => resolve('no'), {
				once: true,
			});
		});
		return await Promise.race([answered, timedOut, cancelled]);
	} catch {
		return 'no';
	} finally {
		clearTimeout(timer);
	}
};

/** Whether a save between the two snapshots recorded anything. */
const recordedBetween = function recordedBetween(
	before: ConsentSnapshot,
	after: ConsentSnapshot
): boolean {
	return (
		after.explicitChoice !== before.explicitChoice ||
		after.vendorChoice !== before.vendorChoice ||
		after.optOut !== before.optOut ||
		// A choice prompt with nothing to decide records an acknowledgement.
		after.noticeDismissal !== before.noticeDismissal
	);
};

/**
 * Record values through the surface rules, so an open surface closes.
 *
 * @returns The snapshot this save committed, before anyone saved again.
 */
const record = async function record(
	kernel: ConsentKernel,
	values: Partial<ConsentState>,
	vendors: Record<string, boolean> | undefined,
	attribution:
		| { actor: 'agent' }
		// The person approved these grants, not a renewal of the rest.
		| { preparedBy: 'agent'; renew: false }
): Promise<ConsentSnapshot> {
	const snapshot = kernel.getSnapshot();
	const open = agentSurface(snapshot) !== 'none';
	const pending = saveConsentSurface(kernel, () =>
		kernel.commands.save(values, {
			...attribution,
			uiSource: sourceOf(snapshot),
			...(vendors && { vendors }),
		})
	);
	// The engine commits before its request, so the person may save again
	// while it is in flight. A stand-in kernel commits later, and may hide
	// its banner first.
	const committed = kernel.getSnapshot();
	if (open) {
		getSurfaceSession(kernel).commit();
	}
	// A failed request stays in the outbox for replay, so it is not the
	// agent's failure.
	await pending.catch(() => undefined);
	return recordedBetween(snapshot, committed)
		? committed
		: kernel.getSnapshot();
};

/** Whether everything `grant` switches on is on in `snapshot`. */
const grantHolds = function grantHolds(
	snapshot: ConsentSnapshot,
	grant: ConsentAgentGrant
): boolean {
	return (
		grant.categories.every((category) =>
			isOn(snapshot, category as AllConsentNames)
		) && grant.vendors.every((vendor) => !isVendorDenied(snapshot, vendor))
	);
};

/** Exactly what a grant the person approved switches on. */
const approvedValues = function approvedValues(grant: ConsentAgentGrant) {
	const values: Partial<ConsentState> = {};
	for (const category of grant.categories) {
		values[category as AllConsentNames] = true;
	}
	const vendors =
		grant.vendors.length > 0
			? Object.fromEntries(grant.vendors.map((id) => [id, true]))
			: undefined;
	return { values, vendors };
};

/** Values and vendors a grant approved by the person records. */
const editValues = function editValues(edit: Edit) {
	const values: Partial<ConsentState> = {};
	for (const [category, value] of edit.categories) {
		if (category !== 'necessary') {
			values[category] = value;
		}
	}
	const vendors =
		edit.vendors.size > 0 ? Object.fromEntries(edit.vendors) : undefined;
	return { values, vendors };
};

/**
 * What a refusal save did. Nothing recorded under a policy that keeps
 * categories on (`none`): it takes no refusal of them, and the agent must
 * not hear that it did.
 */
const refusalOutcome = function refusalOutcome(
	before: ConsentSnapshot,
	after: ConsentSnapshot,
	edit: Edit
): Outcome {
	const recorded = recordedBetween(before, after);
	// Categories the policy kept on are named, even when the rest saved.
	const kept = [...edit.categories]
		.filter(
			([category, value]) =>
				!value && category !== 'necessary' && isOn(after, category)
		)
		.map(([category]) => categoryLabel(after, category));
	if (kept.length > 0) {
		return failAfter(ERRORS.required(listWords(kept)), recorded);
	}
	return recorded ? RECORDED : OK;
};

/**
 * Record what the agent may record alone: refusals. Values already on are
 * left out so the agent never renews a grant. While a choice is owed, the
 * categories the agent did not name are recorded as they show, off, so the
 * prompt is answered as a Save in the dialog would answer it.
 */
const recordRefusals = async function recordRefusals(
	kernel: ConsentKernel,
	edit: Edit,
	answersPrompt = true
): Promise<Outcome> {
	const snapshot = kernel.getSnapshot();
	const values: Partial<ConsentState> = {};
	for (const [category, value] of edit.categories) {
		if (category !== 'necessary' && !value) {
			values[category] = false;
		}
	}
	if (answersPrompt && snapshot.promptRequirement.kind === 'choice') {
		for (const category of snapshot.evaluationPolicy.choiceScope) {
			if (!(edit.categories.has(category) || isOn(snapshot, category))) {
				values[category] = false;
			}
		}
	}
	const vendors: Record<string, boolean> = {};
	for (const [vendor, value] of edit.vendors) {
		if (!(value || isVendorDenied(snapshot, vendor))) {
			vendors[vendor] = false;
		}
	}
	const hasVendors = Object.keys(vendors).length > 0;
	if (Object.keys(values).length === 0 && !hasVendors) {
		return OK;
	}
	const committed = await record(
		kernel,
		values,
		hasVendors ? vendors : undefined,
		{ actor: 'agent' }
	);
	return refusalOutcome(snapshot, committed, edit);
};

/** The edit's values switched on, as an edit of their own. */
const grantsOnly = function grantsOnly(edit: Edit): Edit {
	return {
		categories: new Map([...edit.categories].filter(([, value]) => value)),
		iab: new Map(),
		vendors: new Map([...edit.vendors].filter(([, value]) => value)),
	};
};

/** The edit's values switched off, as an edit of their own. */
const refusalsOnly = function refusalsOnly(edit: Edit): Edit {
	return {
		categories: new Map([...edit.categories].filter(([, value]) => !value)),
		iab: new Map(),
		vendors: new Map([...edit.vendors].filter(([, value]) => !value)),
	};
};

/**
 * Whether granting `grant` would lift an opt-out the visitor recorded. A
 * lift takes the two-step confirmation in the dialog (11 CCR §7028(a)),
 * whoever asks.
 */
const liftsOptOut = function liftsOptOut(
	snapshot: ConsentSnapshot,
	grant: ConsentAgentGrant
): boolean {
	const sale = resolveSaleRight(snapshot);
	// Under the EU regime a refused category is a cookie choice, not an
	// opt-out of sale: only a held opt-out, or a US regime, takes the lift.
	if (sale.category === null || !grant.categories.includes(sale.category)) {
		return false;
	}
	// A held opt-out record is lifted whatever the control shows; under a
	// US regime the visitor's own refusal is one too.
	return (
		resolveOptOutState(snapshot).honored ||
		(isUSRegime(snapshot) &&
			sale.selected === 'protect' &&
			sale.source !== 'default')
	);
};

/** Whether the dialog applies switches at once, with no Save to stage for. */
const appliesAtOnce = isUSRegime;

/** The hand-off failed to reach a dialog: the agent must ask in words. */
const noDialog = (grant: ConsentAgentGrant): Outcome => ({
	askPerson: personQuestion(grant.need, 'elsewhere'),
	message: ERRORS.noDialog(grant.need),
	needsPerson: grant.need,
	ok: false,
});

/**
 * Open the dialog for the person without staging the grant, where the
 * dialog cannot hold one: a US dialog applies its switches at once, an IAB
 * dialog has its own state, and lifting an opt-out takes the sale
 * confirmation, which opens here. The marker still attributes the
 * person's confirmation to the agent's preparation.
 */
const handOffUnstaged = async function handOffUnstaged(
	kernel: ConsentKernel,
	grant: ConsentAgentGrant
): Promise<Outcome> {
	const snapshot = kernel.getSnapshot();
	showConsentSurface(kernel, 'dialog');
	setConsentHandoff(kernel, { categories: {}, need: grant.need, vendors: {} });
	// The IAB dialog keeps its own state; the others attach a draft.
	const shown =
		getConsentHandoff(kernel) !== null &&
		(await (isIABPolicy(snapshot)
			? whenIABDialogShown(DIALOG_WAIT)
			: whenDraftShown(kernel, DIALOG_WAIT))) &&
		getConsentHandoff(kernel) !== null;
	if (!shown) {
		setConsentHandoff(kernel, null);
		return noDialog(grant);
	}
	// Only a US dialog shows the sale control and its confirmation.
	if (isUSRegime(snapshot) && liftsOptOut(snapshot, grant)) {
		getSurfaceSession(kernel).openConfirmation('sale');
	}
	return {
		askPerson: personQuestion(grant.need, 'unstaged'),
		handedOff: true,
		message: ERRORS.needsPersonUnstaged(grant.need),
		needsPerson: grant.need,
		ok: false,
	};
};

/**
 * Save IAB changes through the CMP. Refusals go through, attributed to the
 * agent. A grant needs the person: through the site's `allow`, or in the
 * dialog, which opens for them; the TCF dialog stages nothing, so the
 * message names what to switch on.
 */
const saveIABEdit = async function saveIABEdit(
	kernel: ConsentKernel,
	options: ConsentAgentOptions,
	edit: Edit,
	run: ConsentAgentRun
): Promise<Outcome> {
	const controls = iabControls(kernel);
	if (!controls) {
		return fail(ERRORS.iabLoading());
	}
	const entries = [...edit.iab.values()];
	await controls.whenReady?.();
	if (run.signal?.aborted) {
		return fail(ERRORS.cancelled());
	}
	revertUnsavedGrants(controls, kernel.getSnapshot());
	// Against the saved state: a value the visitor staged but never saved
	// is not on, so switching it on still needs the person.
	const grant = grantsIn(kernel.getSnapshot(), edit);
	// Refusals first, as the agent's: a grant the person never confirms
	// cannot hold them back (GDPR Art. 7(3)).
	let recorded = false;
	const refusals = entries.filter(({ value }) => !value);
	if (refusals.length > 0) {
		const saved = await saveIAB(kernel, controls, { actor: 'agent' }, () => {
			revertUnsavedGrants(controls, kernel.getSnapshot(), undefined, true);
			for (const { target } of refusals) {
				applyIABValue(controls, target, false);
			}
		});
		({ recorded } = saved);
		// The CMP discards a save whose selections moved while it encoded.
		if (!authorityHolds(saved.authority, refusals)) {
			return fail(
				ERRORS.notSaved(
					`Turn off ${listWords(refusals.map(({ target }) => target.label))}`
				)
			);
		}
	}
	if (grant === null) {
		return recorded ? RECORDED : OK;
	}
	if (!(options.allow && run.trusted)) {
		return { ...(await handOffUnstaged(kernel, grant)), recorded } as Outcome;
	}
	const asked = recordsOf(kernel.getSnapshot());
	const inForce = authorityInForce(kernel.getSnapshot());
	const answer = await askPerson(options, grant, run.signal);
	if (answer !== 'yes') {
		return failAfter(
			answer === 'timeout'
				? ERRORS.timedOut(grant.need)
				: ERRORS.declined(grant.need),
			recorded
		);
	}
	// The person approved this grant; anything that changed while they
	// decided needs a fresh look, the saved choice expiring included.
	if (
		recordsChanged(asked, kernel.getSnapshot()) ||
		authorityInForce(kernel.getSnapshot()) !== inForce ||
		JSON.stringify(grantsIn(kernel.getSnapshot(), edit)) !==
			JSON.stringify(grant)
	) {
		return failAfter(ERRORS.changedWhileWaiting(grant.need), recorded);
	}
	// Only what the person was shown and approved goes into this save:
	// not a value the edit names that was on already, nor anything staged
	// in the CMP while they decided. The second pass catches a selection
	// something staged while the grant was applied.
	const shown = new Set(
		(grant.iab ?? []).map(({ kind, id }) => `${kind}:${String(id)}`)
	);
	const approved = entries.filter(
		({ target, value }) =>
			value &&
			shown.has(
				`${target.kind === 'iab-vendor' ? 'vendor' : target.kind}:${String(target.id)}`
			)
	);
	const keep = new Set(approved.map(({ target }) => target.key));
	const granted = await saveIAB(
		kernel,
		controls,
		// The person approved these grants, not a renewal of the rest.
		{ preparedBy: 'agent', renew: false },
		() => {
			revertUnsavedGrants(controls, kernel.getSnapshot(), undefined, true);
			for (const { target } of approved) {
				applyIABValue(controls, target, true);
			}
		},
		keep
	);
	if (!(granted.recorded && authorityHolds(granted.authority, approved))) {
		// The CMP refuses a save whose selections changed while it encoded:
		// nothing of the grant was recorded.
		return failAfter(ERRORS.notSaved(grant.need), recorded);
	}
	return RECORDED;
};

/**
 * Save the edit. Refusals go through first, so a grant the person never
 * confirms cannot hold them back (GDPR Art. 7(3)). Grants go to the person.
 */
const saveEdit = async function saveEdit(
	kernel: ConsentKernel,
	options: ConsentAgentOptions,
	edit: Edit,
	run: ConsentAgentRun
): Promise<Outcome> {
	if (edit.iab.size > 0) {
		return saveIABEdit(kernel, options, edit, run);
	}
	const grant = grantsIn(kernel.getSnapshot(), edit);
	if (grant === null) {
		return recordRefusals(kernel, edit);
	}
	// Only the refusals the agent named, and before anyone is asked: the
	// person decides the rest, and a grant they never confirm cannot hold
	// a refusal back (GDPR Art. 7(3)).
	const refused = await recordRefusals(kernel, refusalsOnly(edit), false);
	// A refusal the policy would not take is said before anyone is asked.
	if (!refused.ok) {
		return refused;
	}
	const recorded = refused.recorded === true;
	if (
		options.allow !== undefined &&
		run.trusted &&
		!liftsOptOut(kernel.getSnapshot(), grant)
	) {
		const asked = recordsOf(kernel.getSnapshot());
		const answer = await askPerson(options, grant, run.signal);
		if (answer !== 'yes') {
			return failAfter(
				answer === 'timeout'
					? ERRORS.timedOut(grant.need)
					: ERRORS.declined(grant.need),
				recorded
			);
		}
		// The person approved this grant; anything that changed while they
		// decided, such as an opt-out recorded meanwhile, needs a fresh look.
		const after = kernel.getSnapshot();
		if (recordsChanged(asked, after)) {
			return failAfter(ERRORS.changedWhileWaiting(grant.need), recorded);
		}
		const lockedNow = agentCategories(after).some(
			(category) =>
				category.locked !== undefined &&
				grant.categories.includes(category.name)
		);
		if (
			JSON.stringify(grantsIn(after, edit)) !== JSON.stringify(grant) ||
			liftsOptOut(after, grant) ||
			lockedNow
		) {
			return failAfter(ERRORS.changedWhileWaiting(grant.need), recorded);
		}
		// Only what the person approved: values already on are not renewed.
		const { values, vendors } = approvedValues(grant);
		const committed = await record(kernel, values, vendors, {
			preparedBy: 'agent',
			renew: false,
		});
		// Recorded only when it committed: the kernel refuses a grant the
		// policy no longer offers.
		return grantHolds(committed, grant)
			? RECORDED
			: failAfter(ERRORS.notSaved(grant.need), recorded);
	}
	const snapshot = kernel.getSnapshot();
	if (appliesAtOnce(snapshot) || liftsOptOut(snapshot, grant)) {
		return { ...(await handOffUnstaged(kernel, grant)), recorded };
	}
	const { values, vendors } = editValues(grantsOnly(edit));
	// The session drops a hand-off whenever the surface changes, so the
	// dialog opens first.
	showConsentSurface(kernel, 'dialog');
	setConsentHandoff(kernel, {
		categories: values,
		need: grant.need,
		vendors: vendors ?? {},
	});
	// A dialog that loads on demand attaches its switches a moment later; a
	// headless page never does, and then nothing shows the staged choice.
	const shown =
		getConsentHandoff(kernel) !== null &&
		(await whenDraftShown(kernel, DIALOG_WAIT)) &&
		// The dialog may have closed while it loaded.
		getConsentHandoff(kernel) !== null;
	if (!shown) {
		setConsentHandoff(kernel, null);
		return { ...noDialog(grant), recorded };
	}
	return {
		askPerson: personQuestion(grant.need, 'staged'),
		handedOff: true,
		message: ERRORS.needsPerson(grant.need),
		needsPerson: grant.need,
		ok: false,
		recorded,
	};
};

/** Stage one `set` step in the edit. */
const stageSet = function stageSet(
	snapshot: ConsentSnapshot,
	edit: Edit,
	step: ConsentAgentStep
): Outcome {
	const [query, rawValue] = step.args ?? [];
	if (typeof query !== 'string') {
		return fail(
			ERRORS.badArgs('set', { action: 'set', args: ['Marketing', false] })
		);
	}
	const value = readSwitch(rawValue);
	if (value === undefined) {
		return fail(ERRORS.badSwitch(rawValue, query));
	}
	const targets = targetsOf(snapshot);
	const found = resolveName(targets, query);
	if ('missing' in found && isIABPolicy(snapshot)) {
		const category = resolveName(categoryTargets(snapshot), query);
		if ('found' in category) {
			return fail(ERRORS.iabCategory(category.found.label));
		}
	}
	if ('missing' in found) {
		return fail(
			ERRORS.unknownTarget(
				query,
				targets
					.filter(
						(target) =>
							target.kind === (isIABPolicy(snapshot) ? 'purpose' : 'category')
					)
					.slice(0, 6)
					.map((target) => target.label)
			)
		);
	}
	if ('ambiguous' in found) {
		return fail(
			ERRORS.ambiguous(
				query,
				found.ambiguous.map((target) => target.label)
			)
		);
	}
	const target = found.found;
	if (isIABTarget(target)) {
		edit.iab.set(target.key, { target, value });
		return OK;
	}
	if (isIABPolicy(snapshot) && target.kind === 'category') {
		return fail(ERRORS.iabCategory(target.label));
	}
	if (target.kind === 'vendor') {
		if (target.fixed) {
			return fail(ERRORS.fixedVendor(target.label));
		}
		edit.vendors.set(target.key, value);
		return OK;
	}
	const category = target.key as AllConsentNames;
	if (category === 'necessary') {
		return value ? OK : fail(ERRORS.required(target.label));
	}
	const locked = agentCategories(snapshot).find(
		(item) => item.name === category
	)?.locked;
	if (value && locked && !isOn(snapshot, category)) {
		return fail(ERRORS.locked(target.label, locked));
	}
	edit.categories.set(category, value);
	return OK;
};

/** Save the edit, if it holds anything, and empty it. */
const flush = async function flush(
	kernel: ConsentKernel,
	options: ConsentAgentOptions,
	edit: Edit,
	run: ConsentAgentRun
): Promise<Outcome> {
	if (isEmpty(edit)) {
		return OK;
	}
	const outcome = await saveEdit(kernel, options, edit, run);
	clear(edit);
	return outcome;
};

/** Opt out of sale and sharing, through the sale control when there is one. */
const optOut = async function optOut(kernel: ConsentKernel): Promise<Outcome> {
	const snapshot = kernel.getSnapshot();
	// A right of US law: elsewhere refusing is the way to say no.
	if (!appliesAtOnce(snapshot)) {
		return fail(ERRORS.noSale());
	}
	const surface = agentSurface(snapshot);
	let recorded = false;
	if (resolveSaleRight(snapshot).available) {
		const { result } = pressSaleRight(kernel, 'protect', { actor: 'agent' });
		// As in `record`: the person may change it again while it is in flight.
		const committed = kernel.getSnapshot();
		if (result) {
			const settled = await result.catch(() => null);
			// A command that rejects, as when the engine fails to load, saved
			// nothing.
			if (settled === null) {
				return fail(ERRORS.notSaved('Opt out'));
			}
			recorded =
				'changed' in settled
					? settled.changed
					: recordedBetween(snapshot, committed) ||
						recordedBetween(snapshot, kernel.getSnapshot());
		}
	} else if (snapshot.evaluationPolicy.model === 'opt-out') {
		const result = await kernel.commands
			.optOut({ actor: 'agent', uiSource: sourceOf(snapshot) })
			.catch(() => null);
		if (result === null) {
			return fail(ERRORS.notSaved('Opt out'));
		}
		recorded = result.ok && result.changed;
	} else {
		return fail(ERRORS.noSale());
	}
	// A rights control keeps its surface open to show the outcome; nobody
	// is looking at it for the agent, so a banner that owes nothing closes.
	if (surface === 'banner') {
		settleSurface(kernel);
		getSurfaceSession(kernel).commit();
	}
	return recorded ? RECORDED : OK;
};

/** Answer a notice. Nothing is recorded on the backend. */
const dismiss = async function dismiss(
	kernel: ConsentKernel
): Promise<Outcome> {
	if (kernel.getSnapshot().promptRequirement.kind !== 'notice') {
		return fail(ERRORS.noNotice());
	}
	await kernel.commands.dismissNotice({ actor: 'agent' });
	settleSurface(kernel);
	getSurfaceSession(kernel).commit();
	return OK;
};

/** Close the dialog, or cancel a hand-off. The banner never closes unanswered. */
const close = function close(kernel: ConsentKernel): Outcome {
	setConsentHandoff(kernel, null);
	const surface = agentSurface(kernel.getSnapshot());
	if (surface === 'banner') {
		return fail(ERRORS.closeBanner());
	}
	if (surface === 'dialog') {
		showConsentSurface(kernel, 'none');
	}
	return OK;
};

/** Refuse every optional category in one action. */
const refuse = async function refuse(
	kernel: ConsentKernel,
	signal?: AbortSignal
): Promise<Outcome> {
	const snapshot = kernel.getSnapshot();
	if (isIABPolicy(snapshot)) {
		const controls = iabControls(kernel);
		if (!controls) {
			return fail(ERRORS.iabLoading());
		}
		await controls.whenReady?.();
		if (signal?.aborted) {
			return fail(ERRORS.cancelled());
		}
		const saved = await saveIAB(kernel, controls, { actor: 'agent' }, () => {
			controls.rejectAll();
		});
		// A refusal the CMP discarded leaves the earlier grants in force.
		if (!authorityRefusesAll(saved.authority)) {
			return fail(ERRORS.notSaved('Refuse all'));
		}
		return saved.recorded ? RECORDED : OK;
	}
	// Every category the visitor decides, off. Not the bulk `'none'`: that
	// clears vendor denials, and a refusal must never let a vendor run.
	const values: Partial<ConsentState> = {};
	for (const category of snapshot.evaluationPolicy.choiceScope) {
		values[category] = false;
	}
	const after = await record(kernel, values, undefined, { actor: 'agent' });
	if (recordedBetween(snapshot, after)) {
		return RECORDED;
	}
	// Nothing recorded: a policy that keeps categories on (`none`) still
	// has them on, and the agent must not report them refused.
	const on = agentCategories(after).filter(
		(category) => !category.required && category.value
	);
	return on.length > 0
		? fail(ERRORS.required(listWords(on.map((category) => category.label))))
		: OK;
};

/**
 * Object to processing under legitimate interest (IAB TCF): for the named
 * purpose or vendor, or every one when the step names none.
 */
const object = async function object(
	kernel: ConsentKernel,
	step: ConsentAgentStep,
	signal?: AbortSignal
): Promise<Outcome> {
	if (!isIABPolicy(kernel.getSnapshot())) {
		return fail(ERRORS.noObjection());
	}
	const controls = iabControls(kernel);
	if (!controls) {
		return fail(ERRORS.iabLoading());
	}
	const [query] = step.args ?? [];
	// Only a name, or nothing for every one: anything else is a mistake,
	// never an objection to all.
	if (query !== undefined && typeof query !== 'string') {
		return fail(
			ERRORS.badArgs('object', { action: 'object', args: ['purpose 2'] })
		);
	}
	// Targets come from the vendor list the CMP has once it is ready.
	await controls.whenReady?.();
	if (signal?.aborted) {
		return fail(ERRORS.cancelled());
	}
	const snapshot = kernel.getSnapshot();
	if (!isIABPolicy(snapshot)) {
		return fail(ERRORS.noObjection());
	}
	// The vendor list failed to load: nothing to name yet.
	if (!snapshot.iab?.gvl) {
		return fail(ERRORS.iabLoading());
	}
	const all = iabTargets(snapshot).filter(
		(target) => target.legitimateInterest === true
	);
	if (all.length === 0) {
		return fail(ERRORS.noObjection());
	}
	let targets = all;
	if (typeof query === 'string' && fold(query) !== 'all') {
		const found = resolveName(all, query);
		if ('missing' in found) {
			return fail(
				ERRORS.unknownObjection(
					query,
					all.slice(0, 5).map((target) => target.label)
				)
			);
		}
		if ('ambiguous' in found) {
			return fail(
				ERRORS.ambiguous(
					query,
					found.ambiguous.map((target) => target.label)
				)
			);
		}
		targets = [found.found];
	}
	const saved = await saveIAB(kernel, controls, { actor: 'agent' }, () => {
		revertUnsavedGrants(controls, kernel.getSnapshot(), undefined, true);
		objectIAB(controls, targets);
	});
	if (!authorityObjects(saved.authority, targets)) {
		return fail(
			ERRORS.notSaved(
				targets === all
					? 'Object to legitimate interest'
					: `Object to ${listWords(targets.map((target) => target.label))}`
			)
		);
	}
	return saved.recorded ? RECORDED : OK;
};

/**
 * Under IAB TCF, purposes and vendors come from the vendor list: until it
 * arrives there is nothing to name or switch on.
 */
const listLoading = function listLoading(
	snapshot: ConsentSnapshot
): Outcome | undefined {
	return isIABPolicy(snapshot) && !snapshot.iab?.gvl
		? fail(ERRORS.iabLoading())
		: undefined;
};

/** Stage every optional category on, for the person to confirm. */
const stageAll = function stageAll(snapshot: ConsentSnapshot, edit: Edit) {
	if (isIABPolicy(snapshot)) {
		for (const target of iabTargets(snapshot)) {
			edit.iab.set(target.key, { target, value: true });
		}
		return;
	}
	for (const category of agentCategories(snapshot)) {
		if (!(category.required || category.locked)) {
			edit.categories.set(category.name as AllConsentNames, true);
		}
	}
};

/** Run one step. */
// oxlint-disable-next-line complexity -- One branch per action keeps the table readable.
const runStep = function runStep(
	kernel: ConsentKernel,
	options: ConsentAgentOptions,
	edit: Edit,
	step: ConsentAgentStep,
	run: ConsentAgentRun
): Outcome | Promise<Outcome> {
	const snapshot = kernel.getSnapshot();
	// An app that owns consent takes requests to open its own settings.
	if (snapshot.externalPermissions && step.action !== 'open') {
		return fail(ERRORS.ownedByApp());
	}
	const handoff = getConsentHandoff(kernel);
	if (handoff && RECORDING.has(step.action)) {
		return fail(ERRORS.waiting(handoff.need));
	}
	switch (step.action) {
		case 'set': {
			return listLoading(snapshot) ?? stageSet(snapshot, edit, step);
		}
		case 'save': {
			return flush(kernel, options, edit, run);
		}
		case 'refuse': {
			clear(edit);
			return refuse(kernel, run.signal);
		}
		case 'object': {
			return object(kernel, step, run.signal);
		}
		case 'allow': {
			const loading = listLoading(snapshot);
			if (loading) {
				return loading;
			}
			stageAll(snapshot, edit);
			return flush(kernel, options, edit, run);
		}
		case 'optOut': {
			return optOut(kernel);
		}
		case 'dismiss': {
			return dismiss(kernel);
		}
		case 'open': {
			showConsentSurface(kernel, 'dialog');
			return OK;
		}
		case 'close': {
			return close(kernel);
		}
		case 'later': {
			if (options.later !== true) {
				return fail(ERRORS.laterOff());
			}
			if (agentSurface(snapshot) === 'banner') {
				kernel.set.activeUI('none');
			}
			return OK;
		}
		default: {
			return fail(ERRORS.unknownAction(step.action, ACTIONS));
		}
	}
};

/** Labels of the categories and vendors whose value moved. */
const changedBetween = function changedBetween(
	before: ConsentSnapshot,
	after: ConsentSnapshot
): string[] {
	const changed: string[] = [];
	const earlier = new Map(
		agentCategories(before).map((category) => [category.name, category.value])
	);
	for (const category of agentCategories(after)) {
		if (earlier.get(category.name) !== category.value) {
			changed.push(category.label);
		}
	}
	for (const vendor of listedVendors(after.vendors?.declared ?? [])) {
		if (
			isVendorDenied(before, vendor.id) !== isVendorDenied(after, vendor.id)
		) {
			changed.push(vendor.name ?? vendor.id);
		}
	}
	if (isIABPolicy(after)) {
		let vendors = 0;
		for (const target of iabTargets(after)) {
			if (iabValue(before, target) !== iabValue(after, target)) {
				if (target.kind === 'iab-vendor') {
					vendors += 1;
				} else {
					changed.push(target.label);
				}
			}
		}
		if (vendors > 0) {
			changed.push(`${vendors} IAB vendor${vendors === 1 ? '' : 's'}`);
		}
	}
	return changed;
};

type Mutable<Type> = { -readonly [Key in keyof Type]: Type[Key] };

/** The state an act result carries, so no second snapshot is needed. */
const resultState = function resultState(
	kernel: ConsentKernel
): ConsentAgentActResult['state'] {
	const snapshot = kernel.getSnapshot();
	const state: Mutable<ConsentAgentActResult['state']> = {
		categories: agentCategories(snapshot),
		surface: agentSurface(snapshot),
	};
	const ask = agentAsk(snapshot);
	if (ask) {
		state.ask = ask;
	}
	const sale = agentSale(snapshot);
	if (sale) {
		state.sale = sale;
	}
	const handoff = getConsentHandoff(kernel);
	if (handoff) {
		state.waitingFor = handoff.need;
	}
	return state;
};

/**
 * Wait for a stand-in kernel's engine, so every check and save runs on the
 * engine's records: a call queued on the stand-in would run after choices
 * the person made meanwhile, checked against none of them.
 *
 * @returns `null` on the engine's own kernel. Otherwise why the steps
 * cannot run, or `null` once the engine is there.
 */
const engineAttached = function engineAttached(
	kernel: ConsentKernel,
	signal: AbortSignal | undefined
): Promise<string | null> | null {
	const whenEngine = (
		kernel as unknown as Record<symbol, (() => Promise<void>) | undefined>
	)[WHEN_ENGINE];
	if (!whenEngine) {
		return null;
	}
	if (signal?.aborted) {
		return Promise.resolve(ERRORS.cancelled());
	}
	return new Promise<string | null>((resolve) => {
		const abort = () => resolve(ERRORS.cancelled());
		signal?.addEventListener('abort', abort, { once: true });
		void (async () => {
			try {
				await whenEngine();
				resolve(null);
			} catch {
				resolve(ERRORS.loading());
			} finally {
				signal?.removeEventListener('abort', abort);
			}
		})();
	});
};

/** Why no step can run now, or `null`. */
const blocked = function blocked(snapshot: ConsentSnapshot): string | null {
	if (snapshot.externalPermissions) {
		return null;
	}
	if (snapshot.policyPending) {
		return ERRORS.loading();
	}
	return hasConsentUI(snapshot) ? null : ERRORS.noConsent();
};

/**
 * A step's action as text for the error: a string as is, anything else
 * as its JSON, which never matches an action.
 */
const actionName = function actionName(action: unknown): string {
	if (typeof action === 'string' || action === undefined) {
		return action ?? '';
	}
	// In angle brackets: `typeof` gives `object`, which is an action.
	if (typeof action === 'function') {
		return '<function>';
	}
	try {
		return JSON.stringify(action) ?? `<${typeof action}>`;
	} catch {
		// A BigInt or a circular value from code.
		return `<${typeof action}>`;
	}
};

const isStep = function isStep(value: unknown): value is ConsentAgentStep {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as { action?: unknown }).action === 'string' &&
		((value as { args?: unknown }).args === undefined ||
			Array.isArray((value as { args?: unknown }).args))
	);
};

/**
 * Why a step's argument values are wrong, or `null`: `set` needs a name
 * and an on/off value, `object` at most a name. Names are matched when the
 * step runs, against what the page shows then.
 */
const badValues = function badValues(
	action: string,
	args: readonly unknown[]
): string | null {
	const [query, value] = args;
	if (action === 'set') {
		if (typeof query !== 'string') {
			return ERRORS.badArgs('set', { action: 'set', args: ARGS.set.sample });
		}
		return readSwitch(value) === undefined
			? ERRORS.badSwitch(value, query)
			: null;
	}
	return action === 'object' && query !== undefined && typeof query !== 'string'
		? ERRORS.badArgs('object', { action: 'object', args: ARGS.object.sample })
		: null;
};

/**
 * Why a step is malformed, or `null`: an unknown action, arguments that
 * are not a list, or too many of them. Dropping arguments that are not a
 * list would turn a step aimed at one thing into one aimed at everything;
 * a `null` for an action that takes none is only an empty field. Extra
 * arguments are a mistake too: `refuse` with a name would refuse
 * everything, `object` with two would object to one.
 */
const malformedStep = function malformedStep(
	raw: unknown
): (Outcome & { ok: false }) | null {
	const { action, args } = (raw ?? {}) as { action?: unknown; args?: unknown };
	if (!(ACTIONS as readonly string[]).includes(action as string)) {
		// Only a string names an action: `["refuse"]` is no action at all.
		return {
			message: ERRORS.unknownAction(actionName(action), ACTIONS),
			ok: false,
		};
	}
	const known = ARGS[action as (typeof ACTIONS)[number]];
	if (
		(!isStep(raw) && !(args === null && action !== 'object')) ||
		(Array.isArray(args) && args.length > known.most)
	) {
		return {
			message: ERRORS.badArgs(action as string, {
				action,
				...(known.sample.length > 0 && { args: known.sample }),
			}),
			ok: false,
		};
	}
	const wrong = badValues(action as string, Array.isArray(args) ? args : []);
	return wrong ? { message: wrong, ok: false } : null;
};

/**
 * Run `input.steps` in order. Stops at the first step that fails; steps
 * before it stay done. `set` values are saved by a later `save`, or at
 * the end of the call.
 */
// oxlint-disable-next-line max-statements, complexity -- The loop, the trailing save and the result in one place.
export const runConsentSteps = async function runConsentSteps(
	kernel: ConsentKernel,
	options: ConsentAgentOptions,
	input: ConsentAgentActInput,
	run: ConsentAgentRun = { trusted: true }
): Promise<ConsentAgentActResult> {
	const waiting = engineAttached(kernel, run.signal);
	const waited = waiting && (await waiting);
	if (waited) {
		return {
			done: 0,
			error: { message: waited, step: 1 },
			ok: false,
			state: resultState(kernel),
		};
	}
	const before = kernel.getSnapshot();
	const steps: unknown = input?.steps;
	const result: Mutable<ConsentAgentActResult> = {
		done: 0,
		ok: true,
		state: resultState(kernel),
	};
	const why = Array.isArray(steps) ? blocked(before) : ERRORS.badSteps();
	if (why !== null) {
		return { ...result, error: { message: why, step: 1 }, ok: false };
	}
	const edit: Edit = {
		categories: new Map(),
		iab: new Map(),
		vendors: new Map(),
	};
	let recorded = false;
	let failure: { step: number; outcome: Outcome & { ok: false } } | null = null;
	let lastSet = 0;
	// The whole call's shape first: a malformed step runs none before it.
	for (const [index, raw] of (steps as unknown[]).entries()) {
		const outcome = malformedStep(raw);
		if (outcome) {
			failure = { outcome, step: index + 1 };
			break;
		}
	}
	for (const [index, raw] of (failure ? [] : (steps as unknown[])).entries()) {
		// A step that passed the shape check; `args: null` reads as none.
		const step: ConsentAgentStep = isStep(raw)
			? raw
			: { action: (raw as { action: string }).action };
		if (step.action === 'set') {
			lastSet = index + 1;
		}
		// A cancelled call writes nothing more, even after it waited its turn.
		if (run.signal?.aborted) {
			failure = {
				outcome: { message: ERRORS.cancelled(), ok: false },
				step: index + 1,
			};
			break;
		}
		// oxlint-disable-next-line no-await-in-loop -- Steps run in order and stop at the first failure.
		const outcome = await runStep(kernel, options, edit, step, run);
		if (!outcome.ok) {
			recorded ||= outcome.recorded === true;
			failure = { outcome, step: index + 1 };
			break;
		}
		recorded ||= outcome.recorded === true;
		result.done = index + 1;
	}
	if (failure === null) {
		const outcome = run.signal?.aborted
			? fail(ERRORS.cancelled())
			: await flush(kernel, options, edit, run);
		recorded ||= outcome.recorded === true;
		if (!outcome.ok) {
			failure = { outcome, step: lastSet };
		}
	}
	if (failure) {
		const { outcome, step } = failure;
		result.ok = false;
		result.error = { message: outcome.message, step };
		if (outcome.needsPerson) {
			result.needsPerson = outcome.needsPerson;
		}
		if (outcome.handedOff) {
			result.handedOff = true;
		}
		if (outcome.askPerson) {
			result.askPerson = outcome.askPerson;
		}
	}
	if (recorded) {
		result.recorded = true;
	}
	const changed = changedBetween(before, kernel.getSnapshot());
	if (changed.length > 0) {
		result.changed = changed;
	}
	result.state = resultState(kernel);
	return result;
};
