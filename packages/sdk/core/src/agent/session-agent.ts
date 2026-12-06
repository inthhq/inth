/**
 * The consent tools on a policies session (contract 2): what every web
 * adapter runs on a hosted or manifest project and under `testing()`.
 *
 * The session's envelope lists what the person may do: purpose switches,
 * vendor (operation) switches, right links, objections and the notice.
 * The tools act on those, as the stock UI does, under the same rules as
 * the contract-1 tools (`act.ts`):
 *
 * - Refusals, withdrawals, objections, opt-outs and a notice's
 *   acknowledgement are recorded as the agent's (`actor.type: 'agent'`,
 *   source `agent-tool`).
 * - Anything that switches something on goes to the person. Without the
 *   site's `allow` callback, settings open with the choice staged and the
 *   person's Save records it (`actor.preparedBy: 'agent'`). With it, the
 *   site asks the person and the save says the agent prepared it.
 * - A switch a held right or a browser signal (GPC) keeps off is locked:
 *   the tools never lift a right.
 *
 * @packageDocumentation
 */

import type { Control, Envelope } from '@inth/policies/envelope';

import type { ConsentKernel } from '../consent-kernel.model';
import { getIABControls } from '../modules/iab-controls';
import type { ConsentSession } from '../session/session';
import {
	getKernelSession,
	wakeKernelSession,
} from '../session/session-kernel-bridge';
import { readGpc } from '../session/signals/gpc';
import {
	announceAgentAnswer,
	readSessionHandoff,
	setSessionHandoff,
} from '../surface-session/session-handoff';
import { askPerson } from './act';
import {
	cap,
	ERRORS,
	LABEL_LIMIT,
	listWords,
	personQuestion,
} from './errors.model';
import {
	CATEGORY_ALIASES,
	fold,
	readSwitch,
	resolveName,
} from './resolve.model';
import type { Named } from './resolve.model';
import type {
	ConsentAgentAction,
	ConsentAgentActInput,
	ConsentAgentActResult,
	ConsentAgentCategory,
	ConsentAgentLock,
	ConsentAgentOptions,
	ConsentAgentQueryInput,
	ConsentAgentQueryResult,
	ConsentAgentSale,
	ConsentAgentState,
	ConsentAgentVendor,
} from './types';

/** How many vendors `consent_query` lists at once. */
const QUERY_LIMIT = 50;

/** Every action `consent_act` takes. */
const ACTIONS: readonly string[] = [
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
];

/** Switches the person turns on or off in settings. */
const SWITCH_KINDS: ReadonlySet<Control['kind']> = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

/** Something a step can name, and how to switch it. */
interface Target extends Named<'category' | 'vendor'> {
	/** The envelope switch, when the policy has one. */
	readonly control?: Control;
	/** A vendor the site declared in code, switched on this device only. */
	readonly codeVendor?: string;
	readonly purposes: readonly string[];
	readonly value: boolean;
	readonly locked?: ConsentAgentLock;
}

/** Whether `kernel` runs a policies session. */
export const isSessionKernel = (kernel: ConsentKernel): boolean =>
	kernel.getSnapshot().contract === 2;

const lockOf = function lockOf(
	control: Control | undefined
): ConsentAgentLock | undefined {
	if (control?.disabled !== true) {
		return undefined;
	}
	switch (control.lockReason) {
		case 'signal-active': {
			return 'gpc';
		}
		case 'right-exercised': {
			return 'opt-out';
		}
		case 'needs-guardian': {
			return 'account';
		}
		default: {
			return undefined;
		}
	}
};

const titleCase = (value: string): string =>
	value.charAt(0).toUpperCase() + value.slice(1);

const labelOf = function labelOf(
	session: ConsentSession,
	control: Control,
	fallback: string
): string {
	const text =
		session.slotText(`control.${control.id}`)?.text ??
		Object.values(control.titles ?? {})[0] ??
		fallback;
	return cap(text, LABEL_LIMIT);
};

const switchValue = function switchValue(
	session: ConsentSession,
	control: Control
): boolean {
	if (typeof control.value === 'boolean') {
		return control.value;
	}
	const [purpose] = control.purposes ?? [];
	return purpose !== undefined && session.has(purpose as never);
};

/** What an envelope switch names: its purpose, or its vendor. */
const switchTarget = function switchTarget(
	session: ConsentSession,
	control: Control
): Target {
	const purposes = control.purposes ?? [];
	const isCategory = control.kind === 'purpose-switch';
	const key = isCategory
		? (purposes[0] ?? control.id)
		: (control.vendor ?? control.operation ?? control.id);
	const locked = lockOf(control);
	return {
		aliases: isCategory ? CATEGORY_ALIASES[key] : undefined,
		control,
		key,
		kind: isCategory ? 'category' : 'vendor',
		label: labelOf(session, control, titleCase(key)),
		purposes,
		value: switchValue(session, control),
		...(locked && { locked }),
	};
};

/** Vendors the site declared in code, which settings switch on this device. */
const codeVendorTargets = function codeVendorTargets(
	session: ConsentSession
): Target[] {
	const refused = new Set(session.codeVendors?.refused);
	return (session.codeVendors?.declared ?? [])
		.filter((vendor) => vendor.presentable)
		.map((vendor) => ({
			codeVendor: vendor.id,
			key: vendor.id,
			kind: 'vendor' as const,
			label: cap(vendor.name ?? vendor.id, LABEL_LIMIT),
			purposes: vendor.categories,
			value:
				!refused.has(vendor.id) &&
				vendor.categories.some((purpose) => session.has(purpose as never)),
		}));
};

/** Every category and vendor a step can name, from the envelope. */
const targetsOf = function targetsOf(
	session: ConsentSession,
	envelope: Envelope
): Target[] {
	const targets: Target[] = [];
	const seen = new Set<string>();
	const add = (target: Target) => {
		if (!seen.has(target.key)) {
			seen.add(target.key);
			targets.push(target);
		}
	};
	for (const control of envelope.controls) {
		if (SWITCH_KINDS.has(control.kind)) {
			add(switchTarget(session, control));
		}
	}
	for (const target of codeVendorTargets(session)) {
		add(target);
	}
	return targets;
};

const rightLinksOf = (envelope: Envelope | null): Control[] =>
	envelope?.controls.filter((control) => control.kind === 'right-link') ?? [];

const saleOf = function saleOf(
	envelope: Envelope | null
): ConsentAgentSale | undefined {
	const links = rightLinksOf(envelope).filter(
		(link) => (link.rights?.length ?? 0) > 0
	);
	if (links.length === 0) {
		return undefined;
	}
	const allowed = links.every((link) => (link.exercised?.length ?? 0) === 0);
	const lock = links.map(lockOf).find((value) => value !== undefined);
	return lock ? { allowed, lock } : { allowed };
};

const surfaceOf = function surfaceOf(
	kernel: ConsentKernel
): ConsentAgentState['surface'] {
	const { activeUI } = kernel.getSnapshot();
	return activeUI === 'banner' || activeUI === 'dialog' ? activeUI : 'none';
};

const modelOf = function modelOf(
	session: ConsentSession,
	envelope: Envelope
): ConsentAgentState['model'] {
	if (session.adapters.some((adapter) => adapter.kind === 'iab-tcf')) {
		return 'iab';
	}
	return envelope.firstLayer === 'choice' ||
		envelope.controls.some((control) => control.kind === 'purpose-switch')
		? 'opt-in'
		: 'opt-out';
};

const categoriesOf = function categoriesOf(
	targets: readonly Target[]
): ConsentAgentCategory[] {
	const categories: ConsentAgentCategory[] = [
		{ label: 'Necessary', name: 'necessary', required: true, value: true },
	];
	for (const target of targets) {
		if (target.kind !== 'category') {
			continue;
		}
		const vendors = targets.filter(
			(other) => other.kind === 'vendor' && other.purposes.includes(target.key)
		).length;
		categories.push({
			label: target.label,
			name: target.key,
			value: target.value,
			...(target.locked && { locked: target.locked }),
			...(vendors > 0 && { vendors }),
		});
	}
	return categories;
};

const actionsOf = function actionsOf(
	envelope: Envelope,
	targets: readonly Target[],
	options: ConsentAgentOptions
): ConsentAgentAction[] {
	const actions: ConsentAgentAction[] = [];
	if (targets.length > 0) {
		actions.push('refuse', 'set', 'save');
	}
	if (saleOf(envelope)?.allowed === true) {
		actions.push('optOut');
	}
	if (envelope.firstLayer === 'notice') {
		actions.push('dismiss');
	}
	if (
		envelope.controls.some((control) => control.kind === 'objection-switch')
	) {
		actions.push('object');
	}
	actions.push('open', 'close');
	if (options.later === true) {
		actions.push('later');
	}
	return actions;
};

/** The browser sends Global Privacy Control, or a right it held still stands. */
const gpcOf = (session: ConsentSession): boolean =>
	readGpc() ||
	session.state.signals.some(
		(signal) => signal.signal === 'gpc' && signal.liftedAt === undefined
	);

/** `consent_snapshot` on a policies session. */
export const sessionAgentState = function sessionAgentState(
	kernel: ConsentKernel,
	options: ConsentAgentOptions
): ConsentAgentState {
	const session = getKernelSession(kernel);
	const envelope = session?.envelope ?? null;
	if (session === null || envelope === null) {
		return { actions: [], categories: [], loading: true, surface: 'none' };
	}
	const targets = targetsOf(session, envelope);
	const handoff = readSessionHandoff(session);
	const ask = session.firstLayer === 'none' ? undefined : session.firstLayer;
	const sale = saleOf(envelope);
	const title = session.slotText('firstLayer.title')?.text;
	const grants = targets.some((target) => !target.value && !target.locked);
	return {
		actions: actionsOf(envelope, targets, options),
		categories: categoriesOf(targets),
		model: modelOf(session, envelope),
		surface: surfaceOf(kernel),
		...(ask && { ask }),
		...(title && { title: cap(title, LABEL_LIMIT) }),
		...(sale && { sale }),
		...(gpcOf(session) && { gpc: true as const }),
		...(grants && { needsPerson: ['set … true', 'allow'] }),
		...(handoff && { waitingFor: handoff.need }),
	};
};

/** `consent_query` on a policies session. */
export const querySessionVendors = function querySessionVendors(
	kernel: ConsentKernel,
	input: ConsentAgentQueryInput = {}
): ConsentAgentQueryResult {
	const session = getKernelSession(kernel);
	const envelope = session?.envelope ?? null;
	if (session === null || envelope === null) {
		return { error: ERRORS.loading(), vendors: [] };
	}
	if (input.within !== undefined) {
		return { error: ERRORS.noObjection(), vendors: [] };
	}
	const targets = targetsOf(session, envelope);
	let category: string | undefined;
	if (input.category !== undefined && input.category !== '') {
		const found = resolveName(
			targets.filter((target) => target.kind === 'category'),
			input.category
		);
		if (!('found' in found)) {
			return {
				error: ERRORS.unknownTarget(
					input.category,
					categoriesOf(targets).map((item) => item.label)
				),
				vendors: [],
			};
		}
		category = found.found.key;
	}
	const text = fold(input.text ?? '');
	const matching = targets.filter(
		(target) =>
			target.kind === 'vendor' &&
			(category === undefined || target.purposes.includes(category)) &&
			(text === '' ||
				fold(target.label).includes(text) ||
				fold(target.key).includes(text))
	);
	const vendors: ConsentAgentVendor[] = matching
		.slice(0, QUERY_LIMIT)
		.map((target) => ({
			categories: target.purposes,
			id: target.key,
			name: target.label,
			value: target.value,
			...(target.locked && { fixed: true as const }),
		}));
	const more = matching.length - vendors.length;
	return more > 0 ? { more, vendors } : { vendors };
};

/** What one call stages and records. */
interface Staged {
	/** Switches turned off, by control id: recorded as the agent's. */
	readonly refusals: Map<string, boolean>;
	/** Vendors declared in code, turned off on this device. */
	readonly codeRefusals: Map<string, boolean>;
	/** What the person has to switch on: control id (or code vendor) to `true`. */
	readonly grants: Map<string, boolean>;
	readonly grantLabels: string[];
	readonly grantCategories: string[];
	readonly grantVendors: string[];
	recorded: boolean;
	/** Settings can't stage the grant (IAB TCF): the person switches it on. */
	unstaged?: boolean;
}

const stateOf = function stateOf(
	kernel: ConsentKernel,
	options: ConsentAgentOptions
): ConsentAgentActResult['state'] {
	const full = sessionAgentState(kernel, options);
	return {
		categories: full.categories,
		surface: full.surface,
		...(full.ask && { ask: full.ask }),
		...(full.sale && { sale: full.sale }),
		...(full.waitingFor && { waitingFor: full.waitingFor }),
	};
};

/** The draft key the settings controller stages for a target. */
const draftKeyOf = (target: Target): string =>
	target.control?.id ??
	`code-vendor:${target.key}@${target.purposes[0] ?? 'marketing'}`;

const stageTarget = function stageTarget(
	staged: Staged,
	target: Target,
	value: boolean
): void {
	if (value) {
		if (target.value) {
			return;
		}
		staged.grants.set(draftKeyOf(target), true);
		staged.grantLabels.push(target.label);
		(target.kind === 'category'
			? staged.grantCategories
			: staged.grantVendors
		).push(target.key);
		return;
	}
	staged.grants.delete(draftKeyOf(target));
	if (target.codeVendor !== undefined) {
		staged.codeRefusals.set(target.codeVendor, false);
	} else if (target.control) {
		staged.refusals.set(target.control.id, false);
	}
};

/** Record what the call refused so far, as the agent's. */
const flushRefusals = async function flushRefusals(
	session: ConsentSession,
	staged: Staged
): Promise<string | null> {
	if (staged.codeRefusals.size > 0 && session.codeVendors) {
		session.codeVendors.prepareSave(new Map(staged.codeRefusals)).commit();
		staged.codeRefusals.clear();
		staged.recorded = true;
	}
	if (staged.refusals.size === 0) {
		return null;
	}
	const draft = new Map(staged.refusals);
	staged.refusals.clear();
	// While the banner asks for a choice, the switches the person has not
	// answered are off: the agent's save refuses them too, so the choice it
	// records answers the banner, as the person's Save in settings does.
	// Never through `includeUntouched`, which grants preselected switches.
	if (session.firstLayer === 'choice') {
		for (const control of session.envelope?.controls ?? []) {
			if (
				SWITCH_KINDS.has(control.kind) &&
				control.value === 'unanswered' &&
				control.disabled !== true &&
				!draft.has(control.id) &&
				// A grant the person is asked about stays theirs to answer.
				!staged.grants.has(control.id)
			) {
				draft.set(control.id, false);
			}
		}
	}
	const result = await session.save({
		by: 'agent',
		draft,
		includeUntouched: false,
	});
	if (!result.ok) {
		return result.reason;
	}
	staged.recorded ||= result.acts.length > 0;
	return null;
};

const describeNeed = (labels: readonly string[]): string =>
	`Turn on ${listWords(labels)}`;

/** Find the target a `set` step names, or the message that lists the right ones. */
const findTarget = function findTarget(
	targets: readonly Target[],
	name: string
): Target | string {
	const found = resolveName(targets, name);
	if ('found' in found) {
		return found.found;
	}
	if ('ambiguous' in found) {
		return ERRORS.ambiguous(
			name,
			found.ambiguous.map((target) => target.label)
		);
	}
	return ERRORS.unknownTarget(
		name,
		categoriesOf(targets)
			.filter((category) => category.required !== true)
			.map((category) => category.label)
	);
};

/** Run one step. Returns an error message, or `null` when it went through. */
// oxlint-disable-next-line complexity, max-lines-per-function -- One switch over the tool's actions.
const runStep = async function runStep(
	kernel: ConsentKernel,
	session: ConsentSession,
	options: ConsentAgentOptions,
	staged: Staged,
	action: string,
	args: readonly unknown[]
): Promise<string | null> {
	const envelope = session.envelope as Envelope;
	const targets = targetsOf(session, envelope);
	// Under IAB TCF every choice goes through the CMP, so the TC string and
	// the record agree: the tools refuse all there, and hand the rest over.
	const iab = modelOf(session, envelope) === 'iab';
	switch (action) {
		case 'refuse': {
			if (iab) {
				const controls = getIABControls(kernel);
				if (!controls) {
					return ERRORS.iabLoading();
				}
				staged.refusals.clear();
				controls.rejectAll();
				await controls.save({ actor: 'agent' });
				staged.recorded = true;
				return null;
			}
			// Categories and policy switches only: a vendor declared in code
			// follows its category, and refusing it here would keep it off
			// after the person later allows that category.
			const refusable = targets.filter(
				(target) => !target.locked && target.codeVendor === undefined
			);
			if (refusable.length === 0 && saleOf(envelope) === undefined) {
				return ERRORS.noConsent();
			}
			for (const target of refusable) {
				stageTarget(staged, target, false);
			}
			return null;
		}
		case 'set': {
			const [name, raw] = args;
			if (typeof name !== 'string') {
				return ERRORS.badArgs('set', {
					action: 'set',
					args: ['Marketing', false],
				});
			}
			const value = readSwitch(raw);
			if (value === undefined) {
				return ERRORS.badSwitch(raw, name);
			}
			if (
				fold(name) === 'necessary' ||
				CATEGORY_ALIASES.necessary?.includes(fold(name))
			) {
				return value ? null : ERRORS.required('Necessary');
			}
			const target = findTarget(targets, name);
			if (typeof target === 'string') {
				return target;
			}
			if (iab) {
				return ERRORS.iabSession(target.label);
			}
			if (value && target.locked) {
				return ERRORS.locked(target.label, target.locked);
			}
			stageTarget(staged, target, value);
			return null;
		}
		case 'allow': {
			if (iab) {
				staged.unstaged = true;
			}
			for (const target of targets) {
				if (!target.locked) {
					stageTarget(staged, target, true);
				}
			}
			return null;
		}
		case 'save': {
			const failed = await flushRefusals(session, staged);
			return failed === null ? null : ERRORS.notSaved(failed);
		}
		case 'optOut': {
			const links = rightLinksOf(envelope);
			if (links.length === 0) {
				return ERRORS.noSale();
			}
			for (const link of links) {
				if (link.disabled === true) {
					continue;
				}
				for (const right of link.rights ?? []) {
					if (link.exercised?.includes(right)) {
						continue;
					}
					// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
					const result = await session.press(link.id, {
						by: 'agent',
						right,
					});
					if (!result.ok) {
						return ERRORS.notSaved(result.reason);
					}
					staged.recorded ||= result.acts.length > 0;
				}
			}
			return null;
		}
		case 'dismiss': {
			if (envelope.firstLayer !== 'notice') {
				return ERRORS.noNotice();
			}
			const result = await session.acknowledge({
				by: 'agent',
			});
			if (!result.ok) {
				return ERRORS.notSaved(result.reason);
			}
			staged.recorded ||= result.acts.length > 0;
			return null;
		}
		case 'object': {
			const objections = envelope.controls.filter(
				(control) =>
					control.kind === 'objection-switch' && control.disabled !== true
			);
			if (objections.length === 0) {
				return ERRORS.noObjection();
			}
			const [name] = args;
			const named =
				typeof name === 'string'
					? resolveName(
							objections.map((control) => ({
								control,
								key: control.id,
								kind: 'objection',
								label: labelOf(session, control, control.id),
							})),
							name
						)
					: null;
			if (named !== null && !('found' in named)) {
				return ERRORS.unknownObjection(
					String(name),
					objections
						.slice(0, 3)
						.map((control) => labelOf(session, control, control.id))
				);
			}
			const chosen = named === null ? objections : [named.found.control];
			for (const control of chosen) {
				// oxlint-disable-next-line no-await-in-loop -- Acts are ordered.
				const result = await session.press(control.id, {
					by: 'agent',
					value: true,
				});
				if (!result.ok) {
					return ERRORS.notSaved(result.reason);
				}
				staged.recorded ||= result.acts.length > 0;
			}
			return null;
		}
		case 'open': {
			kernel.set.activeUI('dialog');
			return null;
		}
		case 'close': {
			if (readSessionHandoff(session)) {
				setSessionHandoff(session, null);
			}
			if (session.firstLayer === 'choice') {
				return ERRORS.closeBanner();
			}
			kernel.set.activeUI('none');
			return null;
		}
		case 'later': {
			if (options.later !== true) {
				return ERRORS.laterOff();
			}
			kernel.set.activeUI('none');
			return null;
		}
		default: {
			return ERRORS.unknownAction(action, ACTIONS);
		}
	}
};

/**
 * Check every step before any runs: an unknown action or a malformed `set`
 * fails the call with nothing recorded.
 */
const malformedStep = function malformedStep(
	steps: readonly unknown[]
): { readonly step: number; readonly message: string } | null {
	for (const [index, step] of steps.entries()) {
		const { action, args } = (step ?? {}) as {
			action?: unknown;
			args?: unknown;
		};
		const name = typeof action === 'string' ? action : String(action);
		if (!ACTIONS.includes(name)) {
			return { message: ERRORS.unknownAction(name, ACTIONS), step: index + 1 };
		}
		if (name !== 'set') {
			continue;
		}
		const [target, value] = Array.isArray(args) ? args : [];
		if (typeof target !== 'string') {
			return {
				message: ERRORS.badArgs('set', {
					action: 'set',
					args: ['Marketing', false],
				}),
				step: index + 1,
			};
		}
		if (readSwitch(value) === undefined) {
			return { message: ERRORS.badSwitch(value, target), step: index + 1 };
		}
	}
	return null;
};

/** Everything named, with its value, to report what a call changed. */
const valuesOf = function valuesOf(
	session: ConsentSession
): Map<string, boolean> {
	const { envelope } = session;
	return new Map(
		envelope === null
			? []
			: targetsOf(session, envelope).map((target) => [
					target.label,
					target.value,
				])
	);
};

const changedBetween = function changedBetween(
	before: ReadonlyMap<string, boolean>,
	after: ReadonlyMap<string, boolean>
): string[] {
	return [...after]
		.filter(
			([label, value]) => before.has(label) && before.get(label) !== value
		)
		.map(([label]) => label);
};

/** One call's report: what it did, and the state after. */
type Report = (
	done: number,
	extra?: Partial<ConsentAgentActResult>
) => ConsentAgentActResult;

const emptyStaged = (): Staged => ({
	codeRefusals: new Map(),
	grantCategories: [],
	grantLabels: [],
	grantVendors: [],
	grants: new Map(),
	recorded: false,
	refusals: new Map(),
});

/** Run the steps in order. Returns the step that failed and why, or `null`. */
const runSteps = async function runSteps(
	kernel: ConsentKernel,
	session: ConsentSession,
	options: ConsentAgentOptions,
	staged: Staged,
	steps: readonly unknown[],
	signal: AbortSignal | undefined,
	from = 0
): Promise<{ readonly index: number; readonly message: string } | null> {
	if (from >= steps.length) {
		return null;
	}
	if (signal?.aborted) {
		return { index: from, message: ERRORS.cancelled() };
	}
	const { action, args } = (steps[from] ?? {}) as {
		action?: unknown;
		args?: unknown;
	};
	const failed = await runStep(
		kernel,
		session,
		options,
		staged,
		typeof action === 'string' ? action : String(action),
		Array.isArray(args) ? args : []
	);
	return failed === null
		? runSteps(kernel, session, options, staged, steps, signal, from + 1)
		: { index: from, message: failed };
};

/** A grant the site's `allow` callback asks the person about. */
const grantThroughSite = async function grantThroughSite(
	session: ConsentSession,
	options: ConsentAgentOptions,
	staged: Staged,
	need: string,
	signal: AbortSignal | undefined
): Promise<Partial<ConsentAgentActResult> | null> {
	const view = session.capture() ?? undefined;
	const answer = await askPerson(
		options,
		{
			categories: staged.grantCategories,
			need,
			vendors: staged.grantVendors,
		},
		signal
	);
	if (answer !== 'yes') {
		return {
			error: {
				message:
					answer === 'timeout' ? ERRORS.timedOut(need) : ERRORS.declined(need),
				step: 0,
			},
			needsPerson: need,
		};
	}
	const saved = await session.save({
		draft: new Map(staged.grants),
		includeUntouched: false,
		preparedBy: 'agent',
		...(view && { view }),
	});
	if (!saved.ok) {
		return {
			error: {
				message:
					saved.reason === 'stale-view'
						? ERRORS.changedWhileWaiting(need)
						: ERRORS.notSaved(need),
				step: 0,
			},
		};
	}
	staged.recorded ||= saved.acts.length > 0;
	return null;
};

/** What the call switches on: asked through the site, or handed to the person. */
const finishGrants = async function finishGrants(
	kernel: ConsentKernel,
	session: ConsentSession,
	options: ConsentAgentOptions,
	staged: Staged,
	report: Report,
	steps: number,
	context: { readonly signal?: AbortSignal; readonly trusted: boolean }
): Promise<ConsentAgentActResult> {
	const need = describeNeed(staged.grantLabels);
	if (options.allow && context.trusted) {
		const failed = await grantThroughSite(
			session,
			options,
			staged,
			need,
			context.signal
		);
		if (failed?.error) {
			return report(steps - 1, {
				...failed,
				error: { ...failed.error, step: steps },
			});
		}
		return report(steps);
	}
	// The person's turn: settings open with the choice staged for their Save.
	kernel.set.activeUI('dialog');
	if (staged.unstaged === true) {
		return report(steps - 1, {
			askPerson: personQuestion(need, 'unstaged'),
			error: { message: ERRORS.needsPersonUnstaged(need), step: steps },
			needsPerson: need,
		});
	}
	setSessionHandoff(session, { draft: new Map(staged.grants), need });
	return report(steps - 1, {
		askPerson: personQuestion(need, 'staged'),
		error: { message: ERRORS.needsPerson(need), step: steps },
		handedOff: true,
		needsPerson: need,
	});
};

/** `consent_act` on a policies session. */
export const runSessionSteps = async function runSessionSteps(
	kernel: ConsentKernel,
	options: ConsentAgentOptions,
	input: ConsentAgentActInput,
	context: { readonly signal?: AbortSignal; readonly trusted: boolean }
): Promise<ConsentAgentActResult> {
	const refused = (error: { step: number; message: string }) => ({
		done: 0,
		error,
		ok: false,
		state: stateOf(kernel, options),
	});
	const steps = (input as { steps?: unknown } | undefined)?.steps;
	if (!Array.isArray(steps) || steps.length === 0) {
		return refused({ message: ERRORS.badSteps(), step: 0 });
	}
	const malformed = malformedStep(steps);
	if (malformed !== null) {
		return refused(malformed);
	}
	const session = getKernelSession(kernel) ?? (await wakeKernelSession(kernel));
	if (session === null || session.envelope === null) {
		return refused({ message: ERRORS.loading(), step: 1 });
	}
	const before = valuesOf(session);
	const staged = emptyStaged();
	// The prompt the banner asks, and the policy it asks under: an agent's
	// answer ends the banner on every surface, as the person's own does.
	const promptOwed = (): boolean => session.firstLayer !== 'none';
	const asked = promptOwed();
	const policy = session.view?.policy.hash;
	const report: Report = (done, extra = {}) => {
		if (asked && !promptOwed() && policy !== undefined) {
			announceAgentAnswer(session, policy);
		}
		const changed = changedBetween(before, valuesOf(session));
		return {
			done,
			ok: extra.error === undefined,
			state: stateOf(kernel, options),
			...(changed.length > 0 && { changed }),
			...(staged.recorded && { recorded: true as const }),
			...extra,
		};
	};
	const failed = await runSteps(
		kernel,
		session,
		options,
		staged,
		steps,
		context.signal
	);
	// What was refused before a failure is still the agent's to record.
	const saveFailed = await flushRefusals(session, staged);
	if (failed !== null) {
		const message =
			staged.recorded && saveFailed === null
				? `${failed.message} ${ERRORS.refusalsSaved()}`
				: failed.message;
		return report(failed.index, {
			error: { message, step: failed.index + 1 },
		});
	}
	if (saveFailed !== null) {
		return report(steps.length - 1, {
			error: { message: ERRORS.notSaved(saveFailed), step: steps.length },
		});
	}
	return staged.grants.size === 0
		? report(steps.length)
		: finishGrants(
				kernel,
				session,
				options,
				staged,
				report,
				steps.length,
				context
			);
};
