import type { Control, Envelope } from '@inth/policies/envelope';
import type { ActorInfo, Observed, Scope } from '@inth/policies/state';
import type { ResolvedPolicy } from '@inth/policies/types';
import type { V3CommandTarget } from '@inth/sdk-schema/v3';

import type { SessionClock } from '../clock';
import type { ActDraft } from '../commands.model';
import {
	acceptAllActs,
	attachAdapters,
	consentStepActs,
	dismissActs,
	exerciseRightActs,
	liftRightActs,
	objectionActs,
	rejectAllActs,
	saveActs,
} from '../commands.model';
import type { OptBackInRefusal } from '../opt-back-in-refusal';
import { optBackInRefusalOf } from '../opt-back-in-refusal';
import { readGpc } from '../signals/gpc';
import {
	flushQuietly,
	joinSeenClears,
	noteDelivered,
	observedOfCapture,
	stillViewed,
	submit,
	viewAtPress,
} from './session-acts';
import {
	authorityFor,
	confirmedRevisions,
	currentObserved,
	findControl,
	heldAdapterRecords,
	isDisposed,
	liftExpiry,
	liftKey,
	openActs,
	viewActs,
} from './session-core-helpers';
import { ageHeld, envelopeFor, notify, recompute } from './session-mirror';
import type {
	ActSource,
	BuildContext,
	ChoiceCommitMeta,
	Core,
	LiftMemory,
	PendingOptBackInRequest,
	PressContext,
	PressOptions,
	PressResult,
} from './session-types';
import { NARROWABLE_ADAPTER_KINDS, TWO_STEP_WINDOW_MS } from './session-types';

const rightOf = function rightOf(
	control: Control,
	options: PressOptions
): string | undefined {
	const rights = control.rights ?? [];
	return options.right !== undefined && rights.includes(options.right)
		? options.right
		: rights[0];
};

/**
 * The revision step 2 expects: step 1's resulting revision (§10.12). While
 * step 1 is the latest act still unacknowledged it is `pending:<requestId>`;
 * when other acts were queued after it, the session flushes first so the
 * server's answer names it.
 */
const stepTwoRevision = async function stepTwoRevision(
	core: Core,
	memory: LiftMemory
): Promise<string | undefined> {
	const stepOneOpen = () =>
		openActs(core).some(
			(a) => a.command.requestId === memory.requestId && a.command.step === 1
		);
	if (stepOneOpen()) {
		if (openActs(core).at(-1)?.command.requestId === memory.requestId) {
			return `pending:${memory.requestId}`;
		}
		if (core.transport !== null) {
			await flushQuietly(core);
		}
	}
	const known =
		memory.resultingRevision ?? core.resulting.get(memory.requestId);
	if (known !== undefined) {
		return known;
	}
	// Without a backend acts stay local; the mirror reads step 1's revision.
	return stepOneOpen()
		? core.mirror.pendingOptBackIns.find(
				(p) => p.requestId === memory.requestId
			)?.resultingRevision
		: undefined;
};

/** {@link optBackInRefusalOf} with the signal this session reads. */
export const liftRefusalNow = (
	core: Core,
	policy: Pick<ResolvedPolicy, 'signals'>,
	right: string
): OptBackInRefusal | undefined =>
	optBackInRefusalOf(
		{ gpc: (core.options.readGpc ?? readGpc)(), policy },
		right
	);

/**
 * Step 1 of this right and scope: the session's memory, or a pending lift
 * the mirror holds (from the server or the outbox) after a reload.
 */
const stepOneOf = function stepOneOf(
	core: Core,
	right: string,
	scope: Scope
): LiftMemory | undefined {
	const key = liftKey(right, scope);
	const memory = core.lifts.get(key);
	if (
		memory !== undefined &&
		!core.cancelledOptBackIns.has(memory.requestId) &&
		core.mirror.pendingOptBackIns.some((p) => p.requestId === memory.requestId)
	) {
		return memory;
	}
	// Step 1 was completed or cancelled (here or in another tab): start over.
	core.lifts.delete(key);
	const pending = core.mirror.pendingOptBackIns.find(
		(p) =>
			p.right === right &&
			p.scope === scope &&
			!core.cancelledOptBackIns.has(p.requestId)
	);
	if (pending === undefined) {
		return undefined;
	}
	const queued = viewActs(core).find(
		(a) =>
			a.command.requestId === pending.requestId &&
			a.command.action === 'opt-back-in' &&
			a.command.step === 1
	);
	return {
		actor: pending.actor,
		at: Date.parse(pending.at),
		authority: pending.authority,
		observed: queued?.observed ?? {
			pending: [...pending.observedPending],
			revisions: confirmedRevisions(core),
		},
		requestId: pending.requestId,
		resultingRevision: core.resulting.get(pending.requestId),
		scope,
	};
};

/** Step 1s of `scope` still inside their window, as the facade lists them. */
export const pendingOptBackInsOf = function pendingOptBackInsOf(
	core: Core,
	scope: Scope
): PendingOptBackInRequest[] {
	const policy = core.view?.policy;
	const env = envelopeFor(core, scope);
	const now = core.clock.nowMs();
	return (policy?.rights ?? []).flatMap((definition) => {
		const memory = stepOneOf(core, definition.id, scope);
		if (memory === undefined || now - memory.at > TWO_STEP_WINDOW_MS) {
			return [];
		}
		const control = env?.controls.find(
			(c) => c.kind === 'right-link' && (c.rights ?? []).includes(definition.id)
		);
		return [
			{
				control: control?.id ?? null,
				expiresAt: liftExpiry(memory),
				requestId: memory.requestId,
				right: definition.id,
				scope,
			},
		];
	});
};

export const cancelOptBackIn = function cancelOptBackIn(
	core: Core,
	requestId: string
): void {
	const pending = core.mirror.pendingOptBackIns.find(
		(p) => p.requestId === requestId
	);
	let at = pending === undefined ? core.clock.nowMs() : Date.parse(pending.at);
	for (const [key, memory] of core.lifts) {
		if (memory.requestId === requestId) {
			({ at } = memory);
			core.lifts.delete(key);
		}
	}
	core.cancelledOptBackIns.set(requestId, at);
	recompute(core);
};

/** Step 1 of a lift: in two steps when the right asks for it, else the lift itself. */
// oxlint-disable-next-line require-await -- A clear made while the lift is prepared is seen before it is built.
const liftDrafts = async function liftDrafts(
	core: Core,
	control: Control,
	right: string,
	scope: Scope,
	actor: ActorInfo,
	observed: Observed
): Promise<{
	drafts: ActDraft[];
	requestId?: string;
	step?: 1;
	/** Records the step in the session's memory once it was submitted. */
	commit?: (actualObserved?: Observed) => LiftMemory;
}> {
	const definition = core.view?.policy.rights.find((r) => r.id === right);
	if (definition?.twoStepOptBackIn !== true) {
		return { drafts: liftRightActs(control, right) };
	}
	const requestId = core.uuid();
	const now = core.clock.nowMs();
	return {
		commit: (actualObserved) => {
			const memory: LiftMemory = {
				actor: actor.type,
				at: now,
				authority: authorityFor(core, actor, scope),
				observed: actualObserved ?? observed,
				requestId,
				scope,
			};
			core.lifts.set(liftKey(right, scope), memory);
			return memory;
		},
		drafts: liftRightActs(control, right, 1),
		requestId,
		step: 1,
	};
};

const confirmationOf = (control: Control, memory: LiftMemory) => ({
	control: control.id,
	expiresAt: liftExpiry(memory),
	requestId: memory.requestId,
	step: 2 as const,
});

/** D16: a control offered to one actor, pressed in the other's session. */
export const wrongActor = function wrongActor(
	control: Control,
	actor: ActorInfo
): 'needs-guardian' | 'needs-self' | null {
	if (control.actor === 'guardian' && actor.type !== 'guardian') {
		return 'needs-guardian';
	}
	if (control.actor === 'self' && actor.type !== 'subject') {
		return 'needs-self';
	}
	return null;
};

const pressStep = function pressStep(p: PressContext): Promise<PressResult> {
	const wrong = wrongActor(p.control, p.actor);
	if (wrong !== null) {
		return Promise.resolve({ ok: false, reason: wrong });
	}
	return submit(
		p.core,
		consentStepActs(p.policy, p.control, p.options.value ?? true),
		p.base
	);
};

const pressSwitch = function pressSwitch(
	p: PressContext
): Promise<PressResult> {
	const value =
		p.options.value ??
		!(
			p.control.value === true ||
			(p.control.value === 'unanswered' && p.control.preselected === true)
		);
	// A separate step for a guardian (or the person only) grants only in that actor's session.
	const wrong =
		p.control.kind === 'separate-switch' && value
			? wrongActor(p.control, p.actor)
			: null;
	if (wrong !== null) {
		return Promise.resolve({ ok: false, reason: wrong });
	}
	const draft = new Map([[p.control.id, value]]);
	return submit(
		p.core,
		attachAdapters(
			saveActs(p.policy, p.core.mirror, p.env, draft, p.control.id, false),
			p.options.adapters
		),
		p.base
	);
};

/**
 * Chooses the scope for a right opt-out/limit/lift press:
 * - explicit `known-person` facade stays `known-person`;
 * - anonymous sessions and `device`-only rights stay `device`;
 * - signed-in sessions exercise `both`/`known-person` rights at `known-person`
 *   scope so opt-outs follow the account across domains;
 * - signed-in lifts target `known-person` when exercised or pending there, and
 *   fall back to `device` when only the device right/signal is active.
 */
const rightActionScope = function rightActionScope(
	core: Core,
	policy: ResolvedPolicy,
	baseScope: Scope,
	right: string,
	lift: boolean
): Scope {
	if (baseScope === 'known-person') {
		return 'known-person';
	}
	if (core.identityToken === null) {
		return 'device';
	}
	const def = policy.rights.find((r) => r.id === right);
	if (def === undefined || def.scope === 'device') {
		return 'device';
	}
	if (lift) {
		const hasKnownPerson =
			core.mirror.rights.some(
				(r) => r.right === right && r.scope === 'known-person'
			) ||
			core.mirror.pendingOptBackIns.some(
				(pl) => pl.right === right && pl.scope === 'known-person'
			);
		if (hasKnownPerson) {
			return 'known-person';
		}
		const hasDevice =
			core.mirror.rights.some(
				(r) => r.right === right && r.scope === 'device'
			) ||
			core.mirror.signals.some(
				(s) =>
					s.right === right &&
					s.scope === 'device' &&
					s.optedBackInAt === undefined
			) ||
			core.mirror.pendingOptBackIns.some(
				(pl) => pl.right === right && pl.scope === 'device'
			);
		if (hasDevice) {
			return 'device';
		}
	}
	return 'known-person';
};

const pressRight = async function pressRight(
	p: PressContext
): Promise<PressResult> {
	const right = rightOf(p.control, p.options);
	if (right === undefined) {
		return { ok: false, reason: 'not-in-envelope' };
	}
	const targetScope = rightActionScope(
		p.core,
		p.policy,
		p.base.scope,
		right,
		p.options.lift === true
	);
	const scopedBase =
		targetScope === p.base.scope
			? p.base
			: {
					...p.base,
					scope: targetScope,
					views: p.base.views?.map((entry) =>
						entry.capture.authority === null &&
						entry.capture.account !== null &&
						entry.capture.account === p.core.account
							? {
									...entry,
									capture: {
										...entry.capture,
										authority: authorityFor(p.core, p.actor, targetScope),
									},
								}
							: entry
					),
				};
	if (p.options.lift !== true) {
		// A restrictive act on the right between the steps cancels step 1.
		p.core.lifts.delete(liftKey(right, targetScope));
		return submit(
			p.core,
			attachAdapters(
				exerciseRightActs(p.policy, p.control, right),
				heldAdapterRecords(p.core, targetScope, NARROWABLE_ADAPTER_KINDS)
			),
			scopedBase
		);
	}
	const refused = liftRefusalNow(p.core, p.policy, right);
	if (refused !== undefined) {
		// Any step 1 of this right goes too: its step 2 would be refused.
		p.core.lifts.delete(liftKey(right, targetScope));
		return { ok: false, reason: refused };
	}
	const waiting = stepOneOf(p.core, right, targetScope);
	if (
		waiting !== undefined &&
		p.core.clock.nowMs() - waiting.at <= TWO_STEP_WINDOW_MS
	) {
		// Only confirm(requestId) takes step 2: pressing the lift again asks for that confirmation again.
		return {
			acts: [],
			confirmationRequired: confirmationOf(p.control, waiting),
			ok: true,
		};
	}
	const viewed = viewAtPress(p.core);
	const observed =
		scopedBase.observed ??
		p.core.envelopeObserved.get(p.env) ??
		currentObserved(p.core);
	const lift = await liftDrafts(
		p.core,
		p.control,
		right,
		targetScope,
		p.actor,
		observed
	);
	joinSeenClears(p.core);
	if (!stillViewed(p.core, viewed)) {
		// A clear, refresh or account change while the lift was prepared.
		return { ok: false, reason: 'stale-view' };
	}
	const result = await submit(
		p.core,
		attachAdapters(lift.drafts, heldAdapterRecords(p.core, targetScope)),
		{
			...scopedBase,
			requestId: lift.requestId,
		}
	);
	if (!result.ok || lift.commit === undefined) {
		return result;
	}
	const queuedStepOne = viewActs(p.core).find(
		(a) =>
			a.command.requestId === lift.requestId &&
			a.command.action === 'opt-back-in' &&
			a.command.step === 1
	);
	const memory = lift.commit(queuedStepOne?.observed);
	recompute(p.core);
	return {
		...result,
		confirmationRequired: confirmationOf(p.control, memory),
	};
};

/** Step 2 of the lift `requestId` names, under the authority step 1 had (§3.4 rule 4, api.md §4.6). */
export const confirmOptBackIn = async function confirmOptBackIn(
	core: Core,
	actor: ActorInfo,
	scope: Scope,
	requestId: string,
	options: Pick<PressOptions, 'source' | 'actionAt'>
): Promise<PressResult> {
	const env = envelopeFor(core, scope);
	if (core.view === null || env === null) {
		return { ok: false, reason: 'policy-pending' };
	}
	const pending = pendingOptBackInsOf(core, scope).find(
		(p) => p.requestId === requestId
	);
	const memory =
		pending === undefined ? undefined : stepOneOf(core, pending.right, scope);
	if (pending === undefined || memory === undefined) {
		return { ok: false, reason: 'step-expired' };
	}
	const refused =
		core.view === null
			? undefined
			: liftRefusalNow(core, core.view.policy, pending.right);
	if (refused !== undefined) {
		return { ok: false, reason: refused };
	}
	if (
		memory.actor !== actor.type ||
		memory.authority !== authorityFor(core, actor, scope)
	) {
		return { ok: false, reason: 'stale-view' };
	}
	const control =
		pending.control === null ? undefined : findControl(env, pending.control);
	if (control === undefined) {
		return { ok: false, reason: 'not-in-envelope' };
	}
	const viewed = viewAtPress(core);
	const expectedRevision = await stepTwoRevision(core, memory);
	joinSeenClears(core);
	if (!stillViewed(core, viewed)) {
		return { ok: false, reason: 'stale-view' };
	}
	if (stepOneOf(core, pending.right, scope)?.requestId !== requestId) {
		// Cancelled, replaced or overtaken while step 2 was prepared.
		return { ok: false, reason: 'step-expired' };
	}
	const result = await submit(
		core,
		attachAdapters(
			liftRightActs(control, pending.right, 2),
			heldAdapterRecords(core, scope)
		),
		{
			actionAt: options.actionAt,
			actor,
			env,
			expectedRevision,
			expiresAt: memory.at + TWO_STEP_WINDOW_MS,
			observed: memory.observed,
			pressed: control,
			requestId,
			scope,
			source: options.source ?? 'custom-ui',
			stepOnePending: () =>
				stepOneOf(core, pending.right, scope)?.requestId === requestId,
		}
	);
	if (result.ok) {
		core.lifts.delete(liftKey(pending.right, scope));
		recompute(core);
	}
	return result;
};

/**
 * A Close or Continue: once core accepted it, the first layer `env` owed
 * is put away for this page load, whatever the act recorded (§4.3), and
 * subscribers hear of it. A refused or failed one changes nothing, nor does
 * one a clear overtook.
 */
export const dismissing = async function dismissing(
	core: Core,
	env: Envelope,
	how: 'close' | 'continue',
	result: Promise<PressResult>
): Promise<PressResult> {
	const policy = core.view?.policy.hash;
	const { resets } = core;
	const out = await result;
	// A clear since the press forgot it: the person is asked again.
	if (
		out.ok &&
		policy !== undefined &&
		!isDisposed(core) &&
		core.resets === resets
	) {
		core.dismissed = { firstLayer: env.firstLayer, how, policy };
		notify(core);
	}
	return out;
};

const pressControl = function pressControl(
	p: PressContext
): Promise<PressResult> {
	const { core, policy, env, control } = p;
	switch (control.kind) {
		case 'accept-all':
			return submit(
				core,
				attachAdapters(acceptAllActs(policy, control), p.options.adapters),
				p.base
			);
		case 'reject-all':
			return submit(
				core,
				attachAdapters(
					rejectAllActs(policy, core.mirror, env, control),
					p.options.adapters
				),
				p.base
			);
		case 'objection-switch':
			return submit(
				core,
				objectionActs(control, p.options.value ?? control.value !== true),
				p.base
			);
		case 'consent-step':
			return pressStep(p);
		case 'purpose-switch':
		case 'operation-switch':
		case 'separate-switch':
			return pressSwitch(p);
		case 'right-link':
			return pressRight(p);
		case 'close':
			return dismissing(
				core,
				env,
				'close',
				submit(core, dismissActs(policy, core.mirror, env, 'close'), p.base)
			);
		case 'acknowledge':
			// Names the notice version the first layer showed (§5, §10.4).
			return control.notice === undefined
				? Promise.resolve({ ok: false, reason: 'not-in-envelope' })
				: submit(
						core,
						[
							{
								action: 'acknowledge',
								control: control.id,
								target: `notice:${p.base.scope}` as V3CommandTarget,
							},
						],
						{ ...p.base, notice: { ...control.notice } }
					);
		default:
			if (ageHeld(core)) {
				return Promise.resolve({ ok: false, reason: 'policy-pending' });
			}
			// Links and status lines record delivery only.
			noteDelivered(core, env, control);
			recompute(core);
			return Promise.resolve({ acts: [], ok: true });
	}
};

const pressChoiceMeta = (
	control: Control,
	options: PressOptions,
	clock: SessionClock
): ChoiceCommitMeta => ({
	actionAt: options.actionAt ?? clock.wallMs(),
	controlKind: control.kind,
});

/**
 * Who an act is by: an agent's own (`by: 'agent'`), one the person pressed
 * after an agent prepared it (`preparedBy: 'agent'`), or the session's.
 *
 * @internal
 */
export const actingActor = function actingActor(
	actor: ActorInfo,
	options: Pick<PressOptions, 'by' | 'preparedBy'>
): ActorInfo {
	if (options.by === 'agent') {
		return { type: 'agent' };
	}
	return options.preparedBy === 'agent'
		? { ...actor, preparedBy: 'agent' }
		: actor;
};

/** The source an act is attributed to: an agent's acts come from its tools. */
export const actingSource = (
	options: Pick<PressOptions, 'by' | 'source'>
): ActSource =>
	options.by === 'agent' ? 'agent-tool' : (options.source ?? 'custom-ui');

export const press = function press(
	core: Core,
	sessionActor: ActorInfo,
	scope: Scope,
	controlId: string,
	options: PressOptions = {}
): Promise<PressResult> {
	const actor = actingActor(sessionActor, options);
	const policy = core.view?.policy;
	const current = envelopeFor(core, scope);
	if (policy === undefined || current === null) {
		return Promise.resolve({ ok: false, reason: 'policy-pending' });
	}
	const revision = core.server?.revision ?? 'root';
	if (options.viewRevision !== undefined && options.viewRevision !== revision) {
		return Promise.resolve({ ok: false, reason: 'stale-view' });
	}
	const { view } = options;
	let capturedObserved: Observed | undefined;
	if (view !== undefined) {
		const resolved = observedOfCapture(core, view);
		if (resolved === null) {
			return Promise.resolve({ ok: false, reason: 'stale-view' });
		}
		capturedObserved = resolved;
	}
	const env = view?.envelope ?? current;
	const control = findControl(env, controlId);
	if (control === undefined) {
		return Promise.resolve({ ok: false, reason: 'not-in-envelope' });
	}
	if (control.disabled === true) {
		return Promise.resolve({ ok: false, reason: 'locked' });
	}
	const base: Omit<BuildContext, 'gpc'> = {
		actionAt: options.actionAt,
		actor,
		choiceMeta: pressChoiceMeta(control, options, core.clock),
		env,
		expectedRevision: view?.expected,
		observed: capturedObserved,
		pressed: control,
		scope,
		source: actingSource(options),
	};
	if (view !== undefined) {
		// Accept-all is checked for what the one the person saw grants.
		base.views = [
			control.kind === 'accept-all'
				? { capture: view, drafts: acceptAllActs(policy, control) }
				: { capture: view },
		];
	}
	return pressControl({ actor, base, control, core, env, options, policy });
};

/**
 * The notice an acknowledgement names (§10.4, §10.12): the requested one,
 * else the one the envelope's acknowledge control names, else the scope's
 * first-layer notice, else its first notice.
 */
export const noticeFor = function noticeFor(
	core: Core,
	env: Envelope | null,
	scope: Scope,
	requested: string | undefined
): { id: string; version: string } | undefined {
	const notices =
		core.view?.policy.notices.filter((n) => n.scope === scope) ?? [];
	if (requested !== undefined) {
		const match = notices.find((n) => n.id === requested);
		return match && { id: match.id, version: match.version };
	}
	const control = env?.controls.find((c) => c.kind === 'acknowledge');
	if (control?.notice !== undefined) {
		return { ...control.notice };
	}
	const shown =
		notices.find((n) => n.placement === 'first-layer') ?? notices[0];
	return shown && { id: shown.id, version: shown.version };
};

export const markDelivered = function markDelivered(
	core: Core,
	target: string
): void {
	const policy = core.view?.policy;
	const at = core.clock.now();
	if (target.startsWith('notice:')) {
		core.deliveredNotices[target] ??= at;
	} else if (target.startsWith('operation:')) {
		core.routes.add(target.slice('operation:'.length));
	} else if (policy) {
		for (const n of policy.notices) {
			if (n.id === target) {
				core.deliveredNotices[n.version] ??= at;
			}
		}
	}
	recompute(core);
};
