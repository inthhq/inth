import { digest } from '@inth/policies/digest';
import type { Control, Envelope } from '@inth/policies/envelope';
import type { WordingVariables } from '@inth/policies/message';
import {
	classifyAction,
	coveringRestrictions,
	restrictionsOf,
} from '@inth/policies/state';
import type { Action, ActorInfo, Observed, Scope } from '@inth/policies/state';
import { SETTINGS_LINK_NOTICE } from '@inth/policies/vocabulary';
import type { V3Decision, V3WireCommand } from '@inth/sdk-schema/v3';
import {
	V3_BATCH_MAX_BYTES,
	V3_SHOWN_MAX_PENDING,
} from '@inth/sdk-schema/v3-wire';

import type { OptionalConsentCategory } from '../../consent-kernel.model';
import type { ActDraft } from '../commands.model';
import { commandBatchExperimentOf } from '../experiment';
import type { QueuedAct } from '../outbox';
import { isRestrictive, jsonBytes } from '../outbox';
import { isValidObserved } from '../record-v4.model';
import { serverSeqOf } from '../session-state.model';
import { observedSignalsOf, readGpc, signalApplications } from '../signals/gpc';
import { commandKind, localActs } from '../wire-command.model';
import { resumeClear } from './session-clear';
import {
	actsOf,
	authorityFor,
	confirmedRevisions,
	currentObserved,
	diagnostic,
	findControl,
	heldAdapterRecords,
	isDisposed,
	mirrorable,
	openActs,
	recordOfProperty,
	shownFor,
} from './session-core-helpers';
import {
	ageHeld,
	effectiveExperimentAssignment,
	envelopeFor,
	previewMirror,
	recompute,
} from './session-mirror';
import {
	batchRequest,
	clickInstant,
	needsBody,
	persistBodies,
	readRecord,
} from './session-storage';
import type {
	BuildContext,
	ChoiceCommitMeta,
	ChoiceCommitObserver,
	ChoiceControlKind,
	CommittedActEntry,
	CommittedChoiceActs,
	Core,
	ExplicitVendorDecisions,
	PressedAct,
	PressedView,
	PressFailure,
	PressResult,
	SaveOptions,
	SavePreview,
	SessionCapture,
	SessionSlotText,
	SubmittedDraft,
	ViewCheck,
} from './session-types';
import {
	CHOICE_ACTIONS,
	NARROWABLE_ADAPTER_KINDS,
	OPTIONAL_PURPOSE_SET,
	PREVIEW_UUID,
} from './session-types';

/**
 * The variables wording is formatted with, on screen and in an act's
 * wording inputs alike (api.md §4.1), so what is shown is what is recorded.
 */
const wordingVariables = (): WordingVariables => ({});

/**
 * The slot a control's label is in, as the pack's template set names it
 * (`controlLabelSlot` in `@inth/policies/templates`): the notice slots
 * for the notice at collection and the persistent settings link, else
 * `control.<id>`.
 */
const labelSlot = function labelSlot(control: {
	readonly id: string;
	readonly kind: string;
}): string {
	if (control.kind === 'notice-at-collection-link') {
		return 'noticeAtCollection.title';
	}
	return control.id === 'links:settings'
		? 'settingsLink.label'
		: `control.${control.id}`;
};

const wordingFor = function wordingFor(
	core: Core,
	control: string,
	env: Envelope
) {
	const wording = core.view?.wording;
	if (wording === undefined) {
		return undefined;
	}
	const names = wording.slots.map(([slot]) => slot);
	const own = labelSlot(
		findControl(env, control) ?? { id: control, kind: control }
	);
	return {
		codeLabels: [],
		language: wording.language,
		slots: names.filter(
			(slot) => slot.startsWith('firstLayer.') || slot === own
		),
		templateSet: wording.templateSet,
		variables: wordingVariables(),
	};
};

/**
 * The first layer's formatting (impl/sdk.md §2.5): each `{name}` becomes its
 * variable. Plural and select need the ICU formatter, which loads with the
 * dialog and is set with `setWordingFormatter`.
 */
const substituteWording = function substituteWording(
	template: string,
	variables: WordingVariables
): string {
	const text = template.replaceAll(/\{\s*[^\s,{}]+\s*\}/gu, (match) => {
		const name = match.slice(1, -1).trim();
		const value = variables[name];
		if (value === undefined) {
			throw new Error(`No variable '${name}'`);
		}
		return value.kind === 'date' ? value.formatted : String(value.value);
	});
	if (/[{}]/u.test(text)) {
		throw new Error('Needs the ICU formatter');
	}
	return typeof text.normalize === 'function' ? text.normalize('NFC') : text;
};

/** A slot's text formatted with {@link wordingVariables}; `null` without the slot or when it does not format. */
export const slotText = function slotText(
	core: Core,
	slot: string
): SessionSlotText | null {
	const row = core.view?.wording?.slots.find(([id]) => id === slot);
	if (row === undefined) {
		return null;
	}
	const [, template, locked, lang] = row;
	try {
		const format = core.formatWording ?? substituteWording;
		return { lang, locked, text: format(template, wordingVariables(), lang) };
	} catch (error) {
		diagnostic(core, 'wording-invalid', { error, slot });
		return null;
	}
};

const isOptionalCategory = (value: string): value is OptionalConsentCategory =>
	OPTIONAL_PURPOSE_SET.has(value);

const isExcludedVendorDecision = (
	decision: V3Decision,
	excluded?: ExplicitVendorDecisions
): boolean =>
	excluded !== undefined &&
	(excluded.operations.has(decision.operation) ||
		excluded.separate.has(`${decision.operation}|${decision.activity ?? ''}`));

const confirmedCategoriesFromActs = (
	commands: readonly V3WireCommand[],
	controlKind: ChoiceControlKind,
	explicitVendors?: ExplicitVendorDecisions
): OptionalConsentCategory[] => {
	const categories = new Set<OptionalConsentCategory>();
	const bulk =
		controlKind === 'accept-all' ||
		controlKind === 'reject-all' ||
		controlKind === 'close' ||
		controlKind === 'continue';
	for (const command of commands) {
		if (!CHOICE_ACTIONS.has(command.action)) {
			continue;
		}
		for (const decision of command.decisions ?? []) {
			if (bulk) {
				if (isOptionalCategory(decision.purpose)) {
					categories.add(decision.purpose);
				}
			} else if (decision.operation.startsWith('purpose:')) {
				const purpose = decision.operation.slice('purpose:'.length);
				if (isOptionalCategory(purpose)) {
					categories.add(purpose);
				}
			} else if (
				controlKind === 'save' &&
				isOptionalCategory(decision.purpose) &&
				!isExcludedVendorDecision(decision, explicitVendors)
			) {
				categories.add(decision.purpose);
			}
		}
	}
	return [...categories];
};

export const explicitVendorDecisions = (
	submitted: ReadonlyMap<string, boolean>,
	current: Envelope,
	options: SaveOptions
): ExplicitVendorDecisions => {
	const operations = new Set<string>();
	const separate = new Set<string>();
	const includeUntouched = options.includeUntouched !== false;
	for (const [id] of submitted) {
		const seenEnv =
			(options.views?.get(id) ?? options.view)?.envelope ?? current;
		const control = findControl(seenEnv, id);
		if (
			control === undefined ||
			control.disabled === true ||
			control.operation === undefined ||
			(control.kind !== 'operation-switch' &&
				control.kind !== 'separate-switch')
		) {
			continue;
		}
		if (includeUntouched && control.value === 'unanswered') {
			continue;
		}
		if (control.kind === 'operation-switch') {
			operations.add(control.operation);
		} else {
			separate.add(`${control.operation}|${control.activity ?? ''}`);
		}
	}
	return { operations, separate };
};

const notifyChoiceCommitted = function notifyChoiceCommitted(
	core: Core,
	committed: readonly CommittedActEntry[],
	ctx: Omit<BuildContext, 'gpc'>,
	meta: ChoiceCommitMeta,
	observer: ChoiceCommitObserver | undefined
): void {
	if (
		core.options.onActsCommitted === undefined &&
		observer?.onCommitted === undefined
	) {
		return;
	}
	if (
		committed.length === 0 ||
		committed.some((entry) => !entry.locallyEffective)
	) {
		return;
	}
	const commands = committed.map((entry) => entry.command);
	const confirmed = new Set<OptionalConsentCategory>(
		meta.choiceCategories ??
			confirmedCategoriesFromActs(
				commands,
				meta.controlKind,
				meta.explicitVendors
			)
	);
	if (confirmed.size === 0) {
		return;
	}
	const payload: CommittedChoiceActs = Object.freeze({
		actionAt: meta.actionAt,
		acts: Object.freeze(commands),
		confirmed: Object.freeze([...confirmed].sort()),
		controlKind: meta.controlKind,
		source: ctx.source === 'signal' ? 'custom-ui' : ctx.source,
	});
	core.options.onActsCommitted?.(payload);
	observer?.onCommitted?.(payload);
};

/**
 * `pending:<requestId>` of the last open act this session mirrors, which
 * the server accepts only if that act is applied just before (api.md
 * §4.3). A restrictive act never chains onto an expanding one: it may pass
 * it while that act waits on backoff (§3.7 rule 2), and no stale check
 * applies to it, so it expects the confirmed revision instead.
 */
const expectedRevisionFor = function expectedRevisionFor(
	core: Core,
	action: Action
): string {
	const last = openActs(core).findLast((a) => mirrorable(core, a));
	return last &&
		(classifyAction(action) !== 'restrictive' || isRestrictive(last))
		? `pending:${last.command.requestId}`
		: (core.server?.revision ?? 'root');
};

/**
 * `pending:<requestId>` is valid only while that act is unacknowledged
 * (§10.6); once the server answered it, an act built now expects the
 * revision it produced (from this tab's acknowledgement or from the row's
 * server `seq`), else `fallback` (the view's own server-confirmed revision
 * for its scope, never a newer revision).
 */
const resolveExpected = function resolveExpected(
	core: Core,
	expected: string,
	fallback: string
): string {
	if (!expected.startsWith('pending:')) {
		return expected;
	}
	const ref = expected.slice('pending:'.length);
	if (openActs(core).some((a) => a.command.requestId === ref)) {
		return expected;
	}
	const resulting = core.resulting.get(ref);
	if (resulting !== undefined) {
		return resulting;
	}
	const seq = serverSeqOf(core.server, ref);
	return seq === null ? fallback : `r${seq}`;
};

/** Interactive fields (api.md §4.1): source, control, envelope, view revision, wording. */
const addInteractive = function addInteractive(
	core: Core,
	command: V3WireCommand,
	control: string,
	ctx: BuildContext,
	storeBody = true
): void {
	if (ctx.source === 'signal' || ctx.env === null) {
		command.source = 'signal';
		return;
	}
	command.source = ctx.source;
	command.control = control;
	command.envelope = ctx.env.hash;
	// The revision the envelope the act names was built for (api.md §4.3 step 4).
	command.viewRevision =
		(findControl(ctx.env, control) ?? ctx.env.controls[0])?.viewRevision ??
		core.server?.revision ??
		'root';
	const wording = wordingFor(core, control, ctx.env);
	if (wording) {
		command.wording = wording;
	}
	if (storeBody) {
		core.bodies.set(ctx.env.hash, ctx.env);
	}
};

const addDraftFields = function addDraftFields(
	command: V3WireCommand,
	draft: ActDraft
): void {
	if (draft.decisions !== undefined) {
		command.decisions = draft.decisions;
	}
	if (draft.right !== undefined) {
		command.right = draft.right;
	}
	if (draft.step !== undefined) {
		command.step = draft.step;
	}
	if (draft.bindings !== undefined) {
		command.signal = 'gpc';
		command.bindings = draft.bindings;
	}
	if (draft.adapters !== undefined && draft.adapters.length > 0) {
		command.adapters = draft.adapters.map((record) => ({ ...record }));
	}
};

const observedFor = (
	core: Core,
	ctx: Pick<BuildContext, 'env' | 'observed'>
): Observed =>
	ctx.observed ??
	(ctx.env ? core.envelopeObserved.get(ctx.env) : undefined) ??
	currentObserved(core);

/** Builds one act; its digest is computed once here and never again (§3.6 rule 1). */
const buildAct = function buildAct(
	core: Core,
	draft: SubmittedDraft,
	ctx: BuildContext,
	preview = false
): QueuedAct {
	const actCtx: BuildContext =
		draft.view === undefined
			? ctx
			: {
					...ctx,
					env: draft.view.env,
					expectedRevision: draft.view.expectedRevision,
					observed: draft.view.observed,
				};
	const requestId = actCtx.requestId ?? (preview ? PREVIEW_UUID : core.uuid());
	const occurredAt =
		actCtx.actionAt === undefined
			? core.clock.now()
			: clickInstant(core.clock, actCtx.actionAt);
	const actObserved = observedFor(core, actCtx);
	const command: V3WireCommand = {
		action: draft.action,
		actor: actCtx.actor,
		expectedRevision: resolveExpected(
			core,
			actCtx.expectedRevision ?? expectedRevisionFor(core, draft.action),
			actObserved.revisions[actCtx.scope]
		),
		idempotencyKey: preview ? PREVIEW_UUID : core.uuid(),
		kind: commandKind(draft.action, draft.target, draft.control),
		occurredAt,
		requestId,
		scope: actCtx.scope,
		target: draft.target,
	};
	addInteractive(core, command, draft.control, actCtx, !preview);
	addDraftFields(command, draft);
	if (draft.action === 'acknowledge' && actCtx.notice !== undefined) {
		command.notice = actCtx.notice.version;
	}
	const backendFree = core.transport === null;
	const act: QueuedAct = {
		account: core.account,
		attempts: 0,
		clearGen: core.clearGen,
		command,
		createdAt: core.clock.nowMs(),
		digest: preview ? 'command:preview' : digest('command', command),
		envelopeHash: command.envelope ?? null,
		nextAt: 0,
		observed: actObserved,
		observedSignals: observedSignalsOf(actCtx.gpc),
		property: core.property,
		shown: shownFor(core),
		status: 'queued',
		subjectId: core.subjectId,
		v: 2,
	};
	const experimentRef = commandBatchExperimentOf(
		effectiveExperimentAssignment(core)
	);
	if (experimentRef !== undefined) {
		act.experiment = experimentRef;
	}
	if (draft.action === 'acknowledge' && actCtx.notice !== undefined) {
		act.noticeId = actCtx.notice.id;
	}
	if (backendFree) {
		// Offline and testing modes send nothing, now or on a later hosted visit (§3.10).
		act.localOnly = true;
	}
	return act;
};

/**
 * A clear the outbox has seen is one this tab's acts are built after (§3.7
 * rule 7): the session takes it before stamping one, or the act would be
 * dropped as from before it.
 */
export const joinSeenClears = function joinSeenClears(core: Core): void {
	const seen = core.outbox.clearGen();
	if (
		!core.epochPending &&
		(seen > core.clearGen ||
			(core.outbox.clearPending && seen === core.clearGen))
	) {
		recompute(core, { persist: false });
		return;
	}
	if (core.minted && core.store !== null && !core.epochPending) {
		const found = core.outbox.detached ? null : readRecord(core);
		const storedSubject =
			found !== null &&
			(found.clearGen ?? 0) >= core.clearGen &&
			recordOfProperty(core, found)
				? found.subject?.subjectId
				: undefined;
		if (
			storedSubject !== undefined &&
			storedSubject !== core.subjectId &&
			!actsOf(core).some((a) => a.subjectId === core.subjectId)
		) {
			core.subjectId = storedSubject;
			core.minted = false;
		}
	}
};

/**
 * Writer rule (§3.9): `signal.applied` goes before any other act built while
 * GPC is present. Runs before any act is built, so it first takes the clears
 * the outbox has seen. Returns the idempotency keys of the acts it queued.
 */
export const queueSignals = function queueSignals(core: Core): Set<string> {
	const queued = new Set<string>();
	if (isDisposed(core)) {
		return queued;
	}
	joinSeenClears(core);
	const policy = core.view?.policy;
	if (policy === undefined) {
		return queued;
	}
	const gpc = (core.options.readGpc ?? readGpc)();
	const applications = signalApplications(core.mirror, gpc, policy);
	for (const app of applications) {
		const draft: SubmittedDraft = {
			action: 'signal',
			bindings: app.bindings,
			control: 'signal',
			target: `right:${app.right}`,
		};
		const held = heldAdapterRecords(core, 'device', NARROWABLE_ADAPTER_KINDS);
		if (held.length > 0) {
			draft.adapters = held;
		}
		const act = buildAct(core, draft, {
			actor: { type: 'subject' },
			env: null,
			gpc,
			// Restrictive system signal never needs shown.pending and must never be blocked by a full queue.
			observed: { pending: [], revisions: confirmedRevisions(core) },
			scope: 'device',
			source: 'signal',
		});
		// Stored in the next transaction; flush() waits for it.
		core.outbox.append(act);
		queued.add(act.command.idempotencyKey);
		recompute(core);
	}
	return queued;
};

/** A locked control whose label the wording lacks, so no surface may show it as the pack's (§4.2). */
const lockedTextMissing = function lockedTextMissing(
	core: Core,
	control: Control
): boolean {
	if (!control.locked) {
		return false;
	}
	const wording = core.view?.wording;
	if (wording === undefined) {
		return true;
	}
	return (
		control.titles?.[wording.language] === undefined &&
		control.titles?.[wording.default] === undefined &&
		slotText(core, labelSlot(control)) === null
	);
};

/** Whether the surface a press was made on (its layer, or the link pressed) had every locked label. */
const showsLockedText = function showsLockedText(
	core: Core,
	env: Envelope,
	pressed: Control | undefined,
	surface: Control['layer']
): boolean {
	const onSurface =
		pressed?.kind === 'notice-at-collection-link'
			? [pressed]
			: env.controls.filter((c) => c.layer === surface);
	return !onSurface.some((c) => lockedTextMissing(core, c));
};

/**
 * A press shows the surface it was on was visible (§4.6), so the notices
 * that surface carries are delivered: the first layer's notices for a
 * press there, and the notice at collection for a press on its link. The
 * settings layer, another persistent link (`links`) and a right's link
 * outside the first layer carry none. A press delivers an objection route
 * only from that objection switch; every other route is delivered by its
 * switch or the settings link being seen (`markDelivered`).
 */
export const noteDelivered = function noteDelivered(
	core: Core,
	env: Envelope,
	pressed: Control | undefined,
	surface: Control['layer'] = pressed?.layer ?? 'first'
): void {
	if (!showsLockedText(core, env, pressed, surface)) {
		// The surface lacked the pack's locked words, so what it showed was not the notice.
		return;
	}
	const at = core.clock.now();
	if (pressed?.kind === 'objection-switch' && pressed.operation !== undefined) {
		core.routes.add(pressed.operation);
	}
	const notices = core.view?.policy.notices ?? [];
	const linked = new Set(
		notices
			.filter((n) => n.placement === 'persistent-link')
			.map((n) => n.version)
	);
	const settingsLink = new Set(
		notices.filter((n) => n.id === SETTINGS_LINK_NOTICE).map((n) => n.version)
	);
	const shown = env.controls.find((c) => c.kind === 'acknowledge')?.notice;
	let delivered: (notice: string) => boolean;
	if (pressed?.kind === 'notice-at-collection-link') {
		delivered = (notice) => linked.has(notice) && !settingsLink.has(notice);
	} else if (surface === 'first' && pressed?.group !== 'links') {
		delivered = (notice) => notice === shown?.version || !linked.has(notice);
	} else {
		return;
	}
	for (const notice of env.notices.filter(delivered)) {
		core.deliveredNotices[notice] ??= at;
	}
};

/** Taken when the press is made: a clear the outbox has seen is from before it. */
export const viewAtPress = function viewAtPress(core: Core): PressedView {
	joinSeenClears(core);
	return {
		account: core.account,
		language: core.view?.wording?.language,
		policy: core.view?.hashes.policy,
		resets: core.resets,
		subjectId: core.subjectId,
		templateSet: core.view?.hashes.templateSet,
	};
};

/**
 * The wording the person read and the authority they pressed as (api.md
 * §4.1, §3.4 rule 7), in a session no clear has emptied since (§3.7 rule 7).
 */
export const stillViewed = (core: Core, viewed: PressedView): boolean =>
	core.view?.hashes.policy === viewed.policy &&
	core.view?.hashes.templateSet === viewed.templateSet &&
	core.view?.wording?.language === viewed.language &&
	core.account === viewed.account &&
	core.subjectId === viewed.subjectId &&
	core.resets === viewed.resets;

/** What the person sees now under this actor and scope. */
export const captureOf = function captureOf(
	core: Core,
	actor: ActorInfo,
	scope: Scope,
	env: Envelope | null = envelopeFor(core, scope)
): SessionCapture | null {
	if (env === null) {
		return null;
	}
	const restrictions = new Set<string>();
	for (const { id } of restrictionsOf(core.mirror)) {
		restrictions.add(id);
		const request = core.events.get(id);
		if (request !== undefined) {
			restrictions.add(request);
		}
	}
	return {
		...viewAtPress(core),
		authority: authorityFor(core, actor, scope),
		envelope: env,
		expected: expectedRevisionFor(core, 'grant'),
		observed: core.envelopeObserved.get(env) ?? currentObserved(core),
		restrictions: [...restrictions],
	};
};

/** The observation a captured view carries, or `null` when it cannot be honoured. */
export const observedOfCapture = (
	core: Core,
	view: SessionCapture
): Observed | null =>
	core.envelopeObserved.get(view.envelope) ??
	(isValidObserved(view.observed) ? view.observed : null);

/**
 * §3.4 rule 3: whether an expansion chosen in `seen` no longer stands. It
 * does not when the session's policy, wording, account or authority moved
 * on since that view, or the mirror holds a restriction covering one of its
 * targets that the view did not show, whatever the switch shows now.
 */
const overtaken = function overtaken(
	core: Core,
	drafts: readonly ActDraft[],
	seen: SessionCapture,
	ctx: Omit<BuildContext, 'gpc'>
): boolean {
	const policy = core.view?.policy;
	if (
		policy === undefined ||
		!stillViewed(core, seen) ||
		seen.authority !== authorityFor(core, ctx.actor, ctx.scope)
	) {
		return true;
	}
	const shown = new Set(seen.restrictions);
	const unseen = (id: string) => {
		const request = core.events.get(id);
		return !shown.has(id) && (request === undefined || !shown.has(request));
	};
	const revision = core.mirror.revisions[ctx.scope];
	return drafts.some((draft) => {
		if (classifyAction(draft.action) !== 'expanding' || draft.step === 2) {
			return false;
		}
		const command: V3WireCommand = {
			action: draft.action,
			actor: ctx.actor,
			expectedRevision: revision,
			idempotencyKey: 'view-check',
			kind: commandKind(draft.action, draft.target, draft.control),
			occurredAt: core.clock.now(),
			requestId: 'view-check',
			scope: ctx.scope,
			target: draft.target,
		};
		addDraftFields(command, draft);
		return localActs(
			command,
			{ observed: currentObserved(core), observedSignals: [] },
			revision
		).some((act) =>
			coveringRestrictions(core.mirror, act, policy).some((r) => unseen(r.id))
		);
	});
};

/**
 * Runs `work` as a caller waiting on writes: without timers, a failed clear
 * commit that holds them is retried now, and again on each failure while
 * someone waits, until it is stored or the page gives IndexedDB up (§3.7
 * rules 6–7).
 */
export const whileWaiting = async function whileWaiting(
	core: Core,
	work: () => Promise<void>
): Promise<void> {
	core.waiters += 1;
	try {
		resumeClear(core);
		await work();
	} finally {
		core.waiters -= 1;
	}
};

export const flushQuietly = async function flushQuietly(
	core: Core
): Promise<void> {
	try {
		await core.hooks.flush(core);
	} catch (error) {
		diagnostic(core, 'flush-failed', error);
	}
};

export const autoFlush = function autoFlush(core: Core): void {
	if (core.transport !== null && core.options.autoFlush !== false) {
		// Sending is fire-and-forget after a press; failures retry with backoff.
		void flushQuietly(core);
	}
};

const actDurableLocally = (core: Core, act: QueuedAct): boolean =>
	core.store !== null &&
	!core.outbox.detached &&
	!core.outbox
		.unsaved()
		.some((u) => u.command.idempotencyKey === act.command.idempotencyKey);

const actSurvived = (core: Core, act: QueuedAct): boolean =>
	actDurableLocally(core, act) || core.resulting.has(act.command.requestId);

const notifyRevocationIfDurable = function notifyRevocationIfDurable(
	core: Core,
	restrictiveBuilt: readonly QueuedAct[]
): void {
	const flushing =
		core.transport !== null && core.options.autoFlush !== false
			? core.flushing
			: null;
	if (restrictiveBuilt.every((act) => actDurableLocally(core, act))) {
		core.options.onRevocation?.(flushing);
		return;
	}
	if (flushing === null) {
		diagnostic(core, 'revocation-not-durable', {
			idempotencyKeys: restrictiveBuilt.map(
				(act) => act.command.idempotencyKey
			),
		});
		return;
	}
	// Storage did not keep the refusal; reload only if the server accepts it.
	void (async () => {
		try {
			await flushing;
		} catch {
			// Flush failures leave the refusal unconfirmed below.
		}
		if (isDisposed(core)) {
			return;
		}
		if (restrictiveBuilt.every((act) => actSurvived(core, act))) {
			core.options.onRevocation?.(null);
			return;
		}
		const alreadyRejected = restrictiveBuilt.some(
			(act) =>
				core.outbox
					.all()
					.find((a) => a.command.idempotencyKey === act.command.idempotencyKey)
					?.status === 'rejected'
		);
		if (!alreadyRejected) {
			diagnostic(core, 'revocation-not-durable', {
				idempotencyKeys: restrictiveBuilt.map(
					(act) => act.command.idempotencyKey
				),
			});
		}
	})();
};

const recomputeEnqueued = function recomputeEnqueued(
	core: Core,
	built: readonly QueuedAct[],
	choiceObserver: ChoiceCommitObserver | undefined
): void {
	const onWillNotify = choiceObserver?.onWillNotify;
	if (onWillNotify === undefined) {
		recompute(core);
		return;
	}
	try {
		recompute(core, {
			beforeNotify: () => {
				const allEffective = built.every(
					(act) => core.localEffective.get(act.command.idempotencyKey) ?? false
				);
				onWillNotify(allEffective);
			},
		});
	} finally {
		choiceObserver?.onDidNotify?.();
	}
};

const enqueue = async function enqueue(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	committed?: CommittedActEntry[]
): Promise<PressedAct[]> {
	if (drafts.length === 0) {
		return [];
	}
	const hasRestrictive = drafts.some(
		(draft) => classifyAction(draft.action) === 'restrictive'
	);
	queueSignals(core);
	const openBefore = hasRestrictive
		? new Set(
				[...core.gates.entries()]
					.filter(
						([key, entry]) => key !== 'purpose:necessary' && entry.open === true
					)
					.map(([key]) => key)
			)
		: null;
	const gpc = (core.options.readGpc ?? readGpc)();
	// Another age's envelope is not offered (§3.3): an act may name it, but nothing in it was delivered.
	if (ctx.env && !ageHeld(core)) {
		noteDelivered(core, ctx.env, ctx.pressed, ctx.surface);
		for (const draft of drafts) {
			if (draft.action === 'object' || draft.action === 'opt-back-in') {
				const control = findControl(ctx.env, draft.control);
				if (control?.kind === 'objection-switch' && control !== ctx.pressed) {
					noteDelivered(core, ctx.env, control, ctx.surface);
				}
			}
		}
	}
	const built: QueuedAct[] = [];
	const appends: Promise<void>[] = [];
	for (const draft of drafts) {
		const act = buildAct(core, draft, { ...ctx, gpc });
		// The body is stored with the act, so no tab sees the act without it.
		appends.push(
			core.outbox.append(act, () => persistBodies(core, [act.envelopeHash]))
		);
		built.push(act);
	}
	recomputeEnqueued(
		core,
		built,
		committed === undefined ? undefined : ctx.choiceObserver
	);
	const revoked =
		openBefore !== null &&
		[...openBefore].some((key) => core.gates.get(key)?.open !== true);
	const hosted = core.transport !== null;
	const pressed = built.map((act) => {
		const locallyEffective =
			core.localEffective.get(act.command.idempotencyKey) ?? false;
		committed?.push({ command: act.command, locallyEffective });
		const localReason = locallyEffective
			? undefined
			: core.localReasons.get(act.command.idempotencyKey);
		const entry: PressedAct = {
			action: act.command.action,
			effective: hosted ? ('pending' as const) : locallyEffective,
			requestId: act.command.requestId,
		};
		if (localReason !== undefined) {
			entry.localReason = localReason;
		}
		return entry;
	});
	// The press resolves once its acts are queued in storage (or kept in memory if it is full).
	await whileWaiting(core, async () => {
		await Promise.all(appends);
		await core.outbox.idle();
	});
	autoFlush(core);
	const restrictiveBuilt = built.filter(isRestrictive);
	if (revoked && !isDisposed(core) && restrictiveBuilt.length > 0) {
		notifyRevocationIfDurable(core, restrictiveBuilt);
	}
	return pressed;
};

/**
 * While the view is for another age cell (§3.3), only restrictive acts are
 * accepted, built with the context the session holds (§3.4 rule 2); the
 * press is refused with `policy-pending` if it asked for anything else.
 */
const refuseForAge = async function refuseForAge(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	const restrictive = drafts.filter(
		(d) => classifyAction(d.action) === 'restrictive'
	);
	const scoped = {
		...ctx,
		scope:
			ctx.scope === 'known-person' && core.identityToken === null
				? ('device' as const)
				: ctx.scope,
	};
	if (restrictive.length === drafts.length) {
		return {
			acts: await enqueue(core, restrictive, scoped, committed),
			ok: true,
		};
	}
	const explicit = (ctx.explicitNotExpanding ?? restrictive).filter(
		(d) => classifyAction(d.action) === 'restrictive'
	);
	await enqueue(core, explicit, scoped);
	return { ok: false, reason: 'policy-pending' };
};

/**
 * Without account authority a restrictive choice applies and is submitted
 * at device scope; an expanding one can't open a gate (§3.4 rule 7).
 */
const submitWithoutAccount = async function submitWithoutAccount(
	core: Core,
	drafts: readonly ActDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	const device = { ...ctx, scope: 'device' as const };
	const restrictive = drafts.filter(
		(d) => classifyAction(d.action) !== 'expanding'
	);
	if (restrictive.length === drafts.length) {
		return {
			acts: await enqueue(core, restrictive, device, committed),
			ok: true,
		};
	}
	await enqueue(core, ctx.explicitNotExpanding ?? restrictive, device);
	return {
		ok: false,
		reason: ctx.actor.type === 'guardian' ? 'needs-guardian' : 'needs-person',
	};
};

/** Whether any view the expansion was chosen in, the press's own included, no longer stands. */
const staleCheck = function staleCheck(
	core: Core,
	expanding: readonly ActDraft[],
	pressedIn: SessionCapture | null,
	ctx: Omit<BuildContext, 'gpc'>
): () => boolean {
	const checks: ViewCheck[] = [
		...(ctx.views ?? []),
		...(pressedIn === null ? [] : [{ capture: pressedIn }]),
	];
	return () => {
		// A signal observed now is queued before anything is built, and may cover the expansion.
		queueSignals(core);
		return checks.some((c) =>
			overtaken(core, c.drafts ?? expanding, c.capture, ctx)
		);
	};
};

/**
 * Whether every draft can be serialized into a valid single-act wire batch
 * without exceeding `V3_SHOWN_MAX_PENDING` or `V3_BATCH_MAX_BYTES`. Pure:
 * never mutates `core.bodies` or consumes `core.uuid()`.
 */
const draftsFitBatch = function draftsFitBatch(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	observed: Observed
): boolean {
	if (core.transport === null || drafts.length === 0) {
		return true;
	}
	const gpc = (core.options.readGpc ?? readGpc)();
	for (const draft of drafts) {
		const act = buildAct(core, draft, { ...ctx, gpc, observed }, true);
		if (act.observed.pending.length > V3_SHOWN_MAX_PENDING) {
			return false;
		}
		const { request } = batchRequest(core, [act], act);
		const env = draft.view?.env ?? ctx.env;
		if (
			request.envelopeBody === undefined &&
			env !== null &&
			(needsBody(core, env.hash) || act.observed.pending.length > 0)
		) {
			request.envelopeBody = env;
		}
		if (jsonBytes(request) > V3_BATCH_MAX_BYTES) {
			return false;
		}
	}
	return true;
};

const flushStale = async function flushStale(core: Core): Promise<PressResult> {
	await core.hooks.flush(core).catch(() => undefined);
	return { ok: false, reason: 'stale-view' };
};

const submitImmediate = async function submitImmediate(
	core: Core,
	drafts: readonly SubmittedDraft[],
	notExpanding: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	observed: Observed,
	refusal: PressFailure | null,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	if (refusal !== null) {
		if (draftsFitBatch(core, notExpanding, ctx, observed)) {
			await enqueue(core, notExpanding, { ...ctx, observed });
		}
		return { ok: false, reason: refusal };
	}
	if (!draftsFitBatch(core, drafts, ctx, observed)) {
		return flushStale(core);
	}
	return {
		acts: await enqueue(core, drafts, { ...ctx, observed }, committed),
		ok: true,
	};
};

const submitAfterFlush = async function submitAfterFlush(
	core: Core,
	drafts: readonly SubmittedDraft[],
	remaining: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>,
	observed: Observed,
	viewed: PressedView,
	pressedIn: SessionCapture | null,
	stale: () => boolean,
	expired: () => boolean,
	committed?: CommittedActEntry[]
): Promise<PressResult> {
	const deferImplicit =
		ctx.explicitNotExpanding !== undefined &&
		ctx.explicitNotExpanding.length === 0;
	const earlyDrafts = deferImplicit
		? []
		: drafts.filter((d) => classifyAction(d.action) !== 'expanding');
	const deferredDrafts = deferImplicit ? drafts : remaining;
	if (!draftsFitBatch(core, earlyDrafts, ctx, observed)) {
		return flushStale(core);
	}
	// The restrictive part goes now, under the view and account pressed (§3.4 rule 2); only the expansion waits.
	const early = await enqueue(
		core,
		earlyDrafts,
		{ ...ctx, observed },
		committed
	);
	// The expansion keeps the revision it was chosen at, so the server sees what was recorded since (§3.4 rule 1).
	const last = early.at(-1);
	const expected =
		ctx.expectedRevision ??
		(last === undefined ? pressedIn?.expected : `pending:${last.requestId}`);
	await core.hooks.flush(core).catch(() => undefined);
	if (ageHeld(core)) {
		// setAge() while this press waited: nothing expanding is built under the old age's view.
		return refuseForAge(core, remaining, { ...ctx, observed }, committed);
	}
	if (!stillViewed(core, viewed) || stale()) {
		// A refresh, another language or account, or a restriction recorded while this press waited.
		return { ok: false, reason: 'stale-view' };
	}
	if (expired()) {
		return { ok: false, reason: 'step-expired' };
	}
	const nextCtx = { ...ctx, expectedRevision: expected };
	if (!draftsFitBatch(core, deferredDrafts, nextCtx, observed)) {
		return { ok: false, reason: 'stale-view' };
	}
	return {
		acts: [
			...early,
			...(await enqueue(
				core,
				deferredDrafts,
				{ ...nextCtx, observed },
				committed
			)),
		],
		ok: true,
	};
};

const submitRefusal = (
	expanding: boolean,
	stale: () => boolean,
	expired: () => boolean
): PressFailure | null => {
	if (!expanding) {
		return null;
	}
	if (stale()) {
		return 'stale-view';
	}
	return expired() ? 'step-expired' : null;
};

export const submit = async function submit(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>
): Promise<PressResult> {
	if (core.view === null) {
		return { ok: false, reason: 'policy-pending' };
	}
	joinSeenClears(core);
	// Capture the view's observation once before any enqueue or flush; it is
	// never recomputed afterwards.
	const observed = observedFor(core, ctx);
	const expanding = drafts.some(
		(d) => classifyAction(d.action) === 'expanding'
	);
	const notExpanding = () =>
		drafts.filter((d) => classifyAction(d.action) !== 'expanding');
	const refusedNotExpanding = () => ctx.explicitNotExpanding ?? notExpanding();
	const observer =
		ctx.choiceMeta === undefined
			? undefined
			: core.options.onChoiceStart?.(ctx.choiceMeta.controlKind, ctx.source);
	const submitCtx =
		observer === undefined
			? { ...ctx, observed }
			: { ...ctx, choiceObserver: observer, observed };
	const committed: CommittedActEntry[] = [];
	let result: PressResult;
	if (ageHeld(core)) {
		result = await refuseForAge(core, drafts, submitCtx, committed);
	} else if (ctx.scope === 'known-person' && core.identityToken === null) {
		result = await submitWithoutAccount(core, drafts, submitCtx, committed);
	} else {
		const viewed = viewAtPress(core);
		const remaining = drafts.filter(
			(d) => classifyAction(d.action) === 'expanding'
		);
		// The press is a view too: what it expands is checked again after every wait.
		const pressedIn = captureOf(core, ctx.actor, ctx.scope, ctx.env);
		const stale = staleCheck(core, remaining, pressedIn, ctx);
		const waits =
			expanding && core.transport !== null && openActs(core).length > 0;
		const expired = () =>
			(ctx.expiresAt !== undefined && core.clock.nowMs() > ctx.expiresAt) ||
			ctx.stepOnePending?.() === false;
		const preRefusal = submitRefusal(expanding, stale, expired);
		result =
			!waits || preRefusal !== null
				? await submitImmediate(
						core,
						drafts,
						preRefusal === null ? notExpanding() : refusedNotExpanding(),
						submitCtx,
						observed,
						preRefusal,
						committed
					)
				: await submitAfterFlush(
						core,
						drafts,
						remaining,
						submitCtx,
						observed,
						viewed,
						pressedIn,
						stale,
						expired,
						committed
					);
	}
	if (result.ok && !isDisposed(core) && ctx.choiceMeta !== undefined) {
		notifyChoiceCommitted(core, committed, ctx, ctx.choiceMeta, observer);
	}
	return result;
};

/**
 * Where `submit` would refuse `drafts` before it queues anything (a held
 * age, a missing account, a view the expansion was chosen in that no
 * longer stands, or a step past its window), else the scope it would
 * build them at.
 */
const previewRefusal = function previewRefusal(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>
): { reason: PressFailure } | { scope: Scope } {
	const expanding = drafts.filter(
		(d) => classifyAction(d.action) === 'expanding'
	);
	const withoutAccount =
		ctx.scope === 'known-person' && core.identityToken === null;
	if (ageHeld(core)) {
		return expanding.length > 0
			? { reason: 'policy-pending' }
			: { scope: withoutAccount ? 'device' : ctx.scope };
	}
	if (withoutAccount) {
		if (expanding.length === 0) {
			return { scope: 'device' };
		}
		return {
			reason: ctx.actor.type === 'guardian' ? 'needs-guardian' : 'needs-person',
		};
	}
	if (expanding.length === 0) {
		return { scope: ctx.scope };
	}
	// Only the views the caller pressed in. A capture taken now would compare
	// the session with itself, and taking it joins clears from other tabs,
	// which recomputes the session: a dry run must change nothing.
	const checks: readonly ViewCheck[] = ctx.views ?? [];
	if (
		checks.some((c) => overtaken(core, c.drafts ?? expanding, c.capture, ctx))
	) {
		return { reason: 'stale-view' };
	}
	const expired =
		(ctx.expiresAt !== undefined && core.clock.nowMs() > ctx.expiresAt) ||
		ctx.stepOnePending?.() === false;
	return expired ? { reason: 'step-expired' } : { scope: ctx.scope };
};

/**
 * The acts `submit` would queue for `drafts`, built without queueing them.
 * Each chains on the one before it, as `submit` queues each act before it
 * builds the next.
 */
const previewActs = function previewActs(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: BuildContext
): QueuedAct[] {
	const built: QueuedAct[] = [];
	for (const [index, draft] of drafts.entries()) {
		const id = `preview-${index}`;
		const act = buildAct(core, draft, { ...ctx, requestId: id }, true);
		const last = built.at(-1);
		const chains =
			last !== undefined &&
			draft.view === undefined &&
			ctx.expectedRevision === undefined &&
			(classifyAction(draft.action) !== 'restrictive' || isRestrictive(last));
		act.command = {
			...act.command,
			...(chains && { expectedRevision: `pending:${last.command.requestId}` }),
			idempotencyKey: id,
		};
		built.push(act);
	}
	return built;
};

/**
 * What `submit` would queue for `drafts` and the gates that would leave,
 * with nothing queued, sent or stored. It refuses where `submit` refuses
 * before it queues anything (see `previewRefusal`) or when the batch is
 * too large to send. It doesn't queue the GPC signal acts `submit` would
 * queue first, and it previews the whole save at once where `submit`
 * would wait for open acts to flush before the expansion.
 */
export const previewSubmit = function previewSubmit(
	core: Core,
	drafts: readonly SubmittedDraft[],
	ctx: Omit<BuildContext, 'gpc'>
):
	| Exclude<SavePreview, { ok: true }>
	| Omit<Extract<SavePreview, { ok: true }>, 'has'> {
	const policy = core.view?.policy;
	if (policy === undefined) {
		return { ok: false, reason: 'policy-pending' };
	}
	const refusal = previewRefusal(core, drafts, ctx);
	if ('reason' in refusal) {
		return { ok: false, reason: refusal.reason };
	}
	const observed = observedFor(core, ctx);
	const buildCtx = { ...ctx, observed, scope: refusal.scope };
	if (!draftsFitBatch(core, drafts, buildCtx, observed)) {
		return { ok: false, reason: 'stale-view' };
	}
	const built = previewActs(core, drafts, {
		...buildCtx,
		gpc: (core.options.readGpc ?? readGpc)(),
	});
	const { gates, outcomes, state } = previewMirror(core, policy, built);
	const hosted = core.transport !== null;
	return {
		acts: built.map((act) => {
			const outcome = outcomes.get(act.command.idempotencyKey);
			const effective = outcome?.effective ?? false;
			const entry: PressedAct = {
				action: act.command.action,
				effective: hosted ? 'pending' : effective,
				requestId: act.command.requestId,
			};
			if (!effective && outcome?.reason !== undefined) {
				entry.localReason = outcome.reason;
			}
			return entry;
		}),
		gates,
		ok: true,
		state,
	};
};
