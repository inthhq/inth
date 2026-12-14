import type { Envelope } from '@inth/policies/envelope';
import { allows as engineAllows } from '@inth/policies/gate';
import { classifyAction } from '@inth/policies/state';
import type { ActorInfo, Observed, Scope } from '@inth/policies/state';
import type { OperationKey } from '@inth/policies/types';
import { syntheticKey } from '@inth/policies/vocabulary';
import type { V3CommandTarget, V3Decision } from '@inth/sdk-schema/v3';
import { emptyV3State, isV3AgeRange } from '@inth/sdk-schema/v3-wire';

import { warnInDevelopment } from '../../libs/is-production';
import {
	canonicalChoicePurposes,
	sameChoicePurposes,
} from '../choice-purposes.model';
import type { ClientPolicy } from '../client-policy.model';
import {
	attachAdapters,
	dismissActs,
	dropCoveredByRefusals,
	repeatSaveActs,
	saveActs,
} from '../commands.model';
import { normalizeSessionExternalPermissions } from '../external';
import { codeVendorsOf, gateHas } from '../gate-has';
import type { HasTarget } from '../has';
import { accountOf } from '../identity';
import {
	autoFlush,
	captureOf,
	explicitVendorDecisions,
	observedOfCapture,
	previewSubmit,
	queueSignals,
	slotText,
	stillViewed,
	submit,
} from './session-acts';
import { clearSession } from './session-clear';
import {
	diagnostic,
	findControl,
	isPending,
	refreshServer,
	statusOf,
	unconfigured,
} from './session-core-helpers';
import { fetchState, refresh, start } from './session-init';
import {
	ageHeld,
	currentFirstLayer,
	effectiveExperimentAssignment,
	effectiveExperimentLayout,
	effectiveExperimentTheme,
	envelopeFor,
	gateInput,
	notify,
	recompute,
} from './session-mirror';
import {
	actingActor,
	actingSource,
	cancelOptBackIn,
	confirmOptBackIn,
	dismissing,
	liftRefusalNow,
	markDelivered,
	noticeFor,
	pendingOptBackInsOf,
	press,
	wrongActor,
} from './session-presses';
import { flush } from './session-sending';
import { clearIdentityState } from './session-sending-errors';
import type {
	ConsentSession,
	Core,
	DraftView,
	SaveOptions,
	SavePlan,
	SessionCapture,
	SessionGateResult,
	SubmittedDraft,
	ViewCheck,
} from './session-types';

const draftViewOf = (
	core: Core,
	seen: SessionCapture | undefined
): DraftView | undefined => {
	if (seen === undefined) {
		return undefined;
	}
	const observed = observedOfCapture(core, seen);
	return observed === null
		? undefined
		: { env: seen.envelope, expectedRevision: seen.expected, observed };
};

const groupSaveByCapture = function groupSaveByCapture(
	core: Core,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions
): Map<SessionCapture | undefined, Map<string, boolean>> | null {
	if (
		options.view !== undefined &&
		observedOfCapture(core, options.view) === null
	) {
		return null;
	}
	const groups = new Map<SessionCapture | undefined, Map<string, boolean>>();
	for (const [id, value] of submitted) {
		const seen = options.views?.get(id) ?? options.view;
		if (seen !== undefined && observedOfCapture(core, seen) === null) {
			return null;
		}
		const group = groups.get(seen) ?? new Map<string, boolean>();
		group.set(id, value);
		groups.set(seen, group);
	}
	return groups;
};

/** Drops, from each expanding draft, the decisions a refusal of the same save covers. */
const filterOutOffDecisions = (
	policy: ClientPolicy,
	expanding: readonly SubmittedDraft[],
	offDecisions: readonly V3Decision[]
): SubmittedDraft[] => {
	const out: SubmittedDraft[] = [];
	for (const draft of expanding) {
		if (draft.decisions === undefined) {
			out.push(draft);
			continue;
		}
		const kept = dropCoveredByRefusals(policy, draft.decisions, offDecisions);
		if (kept.length > 0) {
			out.push({ ...draft, decisions: kept });
		}
	}
	return out;
};

const EMPTY_DRAFT: ReadonlyMap<string, boolean> = new Map();

const planMultiViewSave = function planMultiViewSave(
	core: Core,
	policy: ClientPolicy,
	current: Envelope,
	groups: ReadonlyMap<SessionCapture | undefined, Map<string, boolean>>,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions
): SavePlan {
	const fallbackView = options.view;
	const allowUntouched = options.includeUntouched !== false;
	const renewUnchanged = options.renewUnchanged === true;
	const restrictive: SubmittedDraft[] = [];
	const explicitNotExpanding: SubmittedDraft[] = [];
	const expanding: SubmittedDraft[] = [];
	const offDecisions: V3Decision[] = [];
	const entries: [SessionCapture | undefined, ReadonlyMap<string, boolean>][] =
		[...groups.entries()];
	if (!groups.has(fallbackView)) {
		entries.push([fallbackView, EMPTY_DRAFT]);
	}
	for (const [seen, groupDraft] of entries) {
		const view = draftViewOf(core, seen);
		const groupEnv = seen?.envelope ?? current;
		const includeUntouched =
			allowUntouched &&
			seen === fallbackView &&
			(seen === undefined || stillViewed(core, seen));
		if (groupDraft.size > 0) {
			for (const draft of saveActs(
				policy,
				core.mirror,
				groupEnv,
				groupDraft,
				'save',
				false
			)) {
				if (classifyAction(draft.action) !== 'expanding') {
					explicitNotExpanding.push(
						view === undefined ? draft : { ...draft, view }
					);
				}
			}
		}
		for (const draft of saveActs(
			policy,
			core.mirror,
			groupEnv,
			groupDraft,
			'save',
			includeUntouched,
			submitted,
			core.clock.now(),
			renewUnchanged
		)) {
			const tagged = view === undefined ? draft : { ...draft, view };
			if (classifyAction(draft.action) === 'expanding') {
				expanding.push(tagged);
			} else {
				for (const d of draft.decisions ?? []) {
					offDecisions.push(d);
				}
				restrictive.push(tagged);
			}
		}
	}
	const filtered = filterOutOffDecisions(policy, expanding, offDecisions);
	const views: ViewCheck[] = [];
	for (const [seen] of entries) {
		if (seen === undefined) {
			continue;
		}
		const groupExpanding = filtered.filter(
			(d) => d.view?.env === seen.envelope
		);
		if (groupExpanding.length > 0) {
			views.push({ capture: seen, drafts: groupExpanding });
		}
	}
	return {
		drafts: [...restrictive, ...filtered],
		env: current,
		explicitNotExpanding,
		ok: true,
		views,
	};
};

const planSingleViewSave = function planSingleViewSave(
	core: Core,
	policy: ClientPolicy,
	current: Envelope,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions,
	seen: SessionCapture | undefined
): SavePlan {
	if (submitted.size === 0 && seen !== undefined && !stillViewed(core, seen)) {
		return { ok: false, reason: 'stale-view' };
	}
	const env = seen?.envelope ?? current;
	const includeUntouched =
		options.includeUntouched !== false &&
		(seen === undefined || stillViewed(core, seen));
	const renewUnchanged = options.renewUnchanged === true;
	const explicitNotExpanding =
		submitted.size === 0
			? []
			: saveActs(policy, core.mirror, env, submitted, 'save', false).filter(
					(d) => classifyAction(d.action) !== 'expanding'
				);
	let drafts = saveActs(
		policy,
		core.mirror,
		env,
		submitted,
		'save',
		includeUntouched,
		undefined,
		core.clock.now(),
		renewUnchanged
	);
	if (
		drafts.length === 0 &&
		(options.adapters?.length ?? 0) > 0 &&
		submitted.size > 0
	) {
		drafts = repeatSaveActs(policy, core.mirror, env, submitted);
	}
	const expanding = drafts.filter(
		(d) => classifyAction(d.action) === 'expanding'
	);
	return {
		drafts,
		env,
		expectedRevision: seen?.expected,
		explicitNotExpanding,
		observed:
			seen === undefined
				? undefined
				: (observedOfCapture(core, seen) ?? undefined),
		ok: true,
		views:
			seen !== undefined && expanding.length > 0
				? [{ capture: seen, drafts: expanding }]
				: [],
	};
};

/**
 * Plans the acts and view checks for a `save()`, honouring each switch's
 * captured view (`views.get(id) ?? view`). Switches from distinct views emit
 * separate acts stamped with their own view's envelope, observation and
 * expected revision; an unhonourable capture fails with `stale-view`.
 */
const planSave = function planSave(
	core: Core,
	policy: ClientPolicy,
	current: Envelope,
	submitted: ReadonlyMap<string, boolean>,
	options: SaveOptions
): SavePlan {
	const groups = groupSaveByCapture(core, submitted, options);
	if (groups === null) {
		return { ok: false, reason: 'stale-view' };
	}
	if (groups.size > 1 || (groups.size === 1 && !groups.has(options.view))) {
		return planMultiViewSave(core, policy, current, groups, submitted, options);
	}
	const [only] = groups.keys();
	const seen = only ?? (submitted.size === 0 ? options.view : undefined);
	return planSingleViewSave(core, policy, current, submitted, options, seen);
};

const wrongSaveActor = function wrongSaveActor(
	draft: ReadonlyMap<string, boolean>,
	current: Envelope,
	actor: ActorInfo,
	options: SaveOptions
): 'needs-guardian' | 'needs-self' | null {
	for (const [id, value] of draft) {
		if (!value) {
			continue;
		}
		const seenEnv =
			(options.views?.get(id) ?? options.view)?.envelope ?? current;
		const control = findControl(seenEnv, id);
		if (control?.kind === 'separate-switch') {
			const wrong = wrongActor(control, actor);
			if (wrong !== null) {
				return wrong;
			}
		}
	}
	return null;
};

export const facade = function facade(
	core: Core,
	actor: ActorInfo,
	scope: Scope
): ConsentSession {
	core.dueScopes.add(scope);
	const policyOf = () => core.view?.policy ?? null;
	const warnHas = (message: string) => diagnostic(core, 'has', message);
	const gateOf = (target: HasTarget): SessionGateResult => {
		let key: OperationKey;
		if (typeof target === 'string') {
			key = syntheticKey(target);
		} else if ('operation' in target) {
			key = `${target.service}/${target.operation}`;
		} else {
			key = target.service;
		}
		return (
			core.gates.get(key) ?? {
				nextChangeAt: null,
				open: false,
				reasons: [{ kind: 'unknown-operation', operation: key }],
			}
		);
	};
	const hasIn = (
		gates: ReadonlyMap<OperationKey, SessionGateResult>,
		target: Parameters<ConsentSession['has']>[0]
	): boolean => {
		const codeServices = core.codeServices ?? undefined;
		return gateHas(
			{
				available: core.view !== null && !ageHeld(core),
				codeServices,
				codeVendors: codeServices ? codeVendorsOf(codeServices) : undefined,
				contract: 2,
				gates,
				refusedServices: core.codeVendors?.refused,
				registration: core.view?.registration,
				warn: warnHas,
			},
			target
		);
	};
	const session: ConsentSession = {
		acknowledge: (options = {}) => {
			const current = envelopeFor(core, scope);
			if (current === null) {
				return Promise.resolve({ ok: false, reason: 'policy-pending' });
			}
			if (
				options.viewRevision !== undefined &&
				options.viewRevision !== (core.server?.revision ?? 'root')
			) {
				return Promise.resolve({ ok: false, reason: 'stale-view' });
			}
			let capturedObserved: Observed | undefined;
			if (options.view !== undefined) {
				const resolved = observedOfCapture(core, options.view);
				if (resolved === null) {
					return Promise.resolve({ ok: false, reason: 'stale-view' });
				}
				capturedObserved = resolved;
			}
			// A notice.acknowledged comes only from an acknowledge control (api.md §4.3 step 5): the
			// envelope's, or the one the view showed, which stays on screen once delivered (§4.6).
			const env = options.view?.envelope ?? current;
			const control = env.controls.find((c) => c.kind === 'acknowledge');
			const notice = noticeFor(core, env, scope, options.notice);
			if (
				control?.notice === undefined ||
				notice === undefined ||
				notice.version !== control.notice.version
			) {
				return Promise.resolve({ ok: false, reason: 'not-in-envelope' });
			}
			if (
				!core.view?.policy.notices.some(
					(n) =>
						n.scope === scope &&
						n.id === notice.id &&
						n.version === notice.version
				)
			) {
				return Promise.resolve({ ok: false, reason: 'stale-view' });
			}
			return submit(
				core,
				[
					{
						action: 'acknowledge',
						control: control.id,
						target: `notice:${scope}` as V3CommandTarget,
					},
				],
				{
					actionAt: options.actionAt,
					actor: actingActor(actor, options),
					env,
					expectedRevision: options.view?.expected,
					notice,
					observed: capturedObserved,
					pressed: control,
					scope,
					source: actingSource(options),
				}
			);
		},
		get adapterRecords() {
			return core.mirror.adapters[scope];
		},
		get adapters() {
			return core.view?.adapters ?? [];
		},
		allows(activity) {
			const policy = policyOf();
			return (
				policy !== null &&
				!ageHeld(core) &&
				!unconfigured(core) &&
				engineAllows(activity, gateInput(core, policy, scope))
			);
		},
		as(next) {
			return facade(core, next, 'known-person');
		},
		get awaitingFirstState() {
			// Whatever the status: a start from the kept `/init` answer reports
			// `refreshing` while this read is still out.
			return core.firstStateAttempt === 'out';
		},
		canSave(options = {}) {
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return false;
			}
			const draft = options.draft ?? core.draft;
			if (wrongSaveActor(draft, current, actor, options) !== null) {
				return false;
			}
			const submitted = new Map(draft);
			const planned = planSave(core, policy, current, submitted, options);
			return planned.ok && planned.drafts.length > 0;
		},
		cancel: (requestId) => cancelOptBackIn(core, requestId),
		capture: () => captureOf(core, actor, scope),
		clear: () => clearSession(core),
		clearIdentity() {
			if (core.identityToken === null && core.personState === null) {
				return;
			}
			clearIdentityState(core);
			recompute(core);
		},
		get codeVendors() {
			return core.codeVendors;
		},
		set codeVendors(value) {
			core.codeVendors = value;
		},
		confirm: (requestId, options = {}) => {
			if (
				scope === 'device' &&
				core.identityToken !== null &&
				!pendingOptBackInsOf(core, 'device').some(
					(p) => p.requestId === requestId
				) &&
				pendingOptBackInsOf(core, 'known-person').some(
					(p) => p.requestId === requestId
				)
			) {
				return confirmOptBackIn(
					core,
					actor,
					'known-person',
					requestId,
					options
				);
			}
			return confirmOptBackIn(core, actor, scope, requestId, options);
		},
		get contract() {
			return core.contract;
		},
		dismiss: (how, options = {}) => {
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return Promise.resolve({
					ok: false,
					reason: 'policy-pending',
				} as const);
			}
			let capturedObserved: Observed | undefined;
			if (options.view !== undefined) {
				const resolved = observedOfCapture(core, options.view);
				if (resolved === null) {
					return Promise.resolve({
						ok: false,
						reason: 'stale-view',
					} as const);
				}
				capturedObserved = resolved;
			}
			const env = options.view?.envelope ?? current;
			return dismissing(
				core,
				env,
				how,
				submit(core, dismissActs(policy, core.mirror, env, how), {
					actionAt: options.actionAt,
					actor,
					choiceMeta: {
						actionAt: options.actionAt ?? core.clock.wallMs(),
						controlKind: how,
					},
					env,
					expectedRevision: options.view?.expected,
					observed: capturedObserved,
					scope,
					source: options.source ?? 'custom-ui',
					surface: options.source === 'dialog' ? 'settings' : 'first',
				})
			);
		},
		get dismissed() {
			const { dismissed } = core;
			return dismissed !== null && dismissed.policy === policyOf()?.hash
				? dismissed
				: null;
		},
		dispose() {
			core.phase.send({ type: 'dispose' });
			core.disconnectExternal?.();
			core.disconnectExternal = null;
			core.unlisten?.();
			core.unlisten = null;
			core.listeners.clear();
		},
		get envelope() {
			// None for another age's view (§3.3); restrictive presses still build from it.
			return ageHeld(core) ? null : envelopeFor(core, scope);
		},
		get experiment() {
			return effectiveExperimentAssignment(core);
		},
		get experimentLayout() {
			return effectiveExperimentLayout(core);
		},
		get experimentTheme() {
			return effectiveExperimentTheme(core);
		},
		get externalPermissions() {
			return core.externalPermissions;
		},
		get firstDueEnvelope() {
			const due = core.firstDue.get(scope);
			return due !== undefined &&
				due.policy === policyOf()?.hash &&
				!ageHeld(core)
				? due.envelope
				: null;
		},
		get firstLayer() {
			return currentFirstLayer(core);
		},
		flush: () => flush(core),
		gate: gateOf,
		get gateInput() {
			return core.gateInput;
		},
		get gates() {
			return core.gates;
		},
		has: (target) => hasIn(core.gates, target),
		get iabVendorCheck() {
			return core.iabVendorCheck;
		},
		async identify(identityToken) {
			if (
				identityToken === undefined ||
				identityToken === null ||
				identityToken === ''
			) {
				if (core.identityToken !== null || core.personState !== null) {
					clearIdentityState(core);
					recompute(core);
				}
				return;
			}
			if (unconfigured(core)) {
				return;
			}
			if (core.knownPersonUnavailable) {
				diagnostic(core, 'known-person-not-available');
				warnInDevelopment(
					'Inth: signed-in (known-person) consent is not available on this backend yet; only device-scope consent is supported.'
				);
				return;
			}
			const account = accountOf(identityToken);
			if (account !== core.account && core.personState !== null) {
				// Another account's known-person state is never this one's; its revision still stands.
				core.personState = {
					...emptyV3State(),
					revision: core.personState.revision,
				};
				refreshServer(core);
			}
			core.identityToken = identityToken;
			core.account = account;
			core.awaiting.add('known-person');
			recompute(core);
			await fetchState(core, 'known-person');
			recompute(core);
			await core.outbox.idle();
		},
		liftRefusal: (right) => {
			const policy = policyOf();
			return policy === null ? undefined : liftRefusalNow(core, policy, right);
		},
		markDelivered: (target) => markDelivered(core, target),
		observeSignals() {
			// Writer rule (§3.9): no `signal.applied` before the mirror holds the server's bindings.
			if (
				core.externalPermissions === null &&
				core.phase.matches('ready') &&
				core.awaiting.size === 0
			) {
				const queued = queueSignals(core);
				if (queued.size === 0) {
					recompute(core);
				}
				autoFlush(core);
				return;
			}
			recompute(core);
		},
		get outbox() {
			return core.outbox;
		},
		get pendingOptBackIns() {
			return scope === 'device' && core.identityToken !== null
				? [
						...pendingOptBackInsOf(core, 'device'),
						...pendingOptBackInsOf(core, 'known-person'),
					]
				: pendingOptBackInsOf(core, scope);
		},
		get policy() {
			return policyOf();
		},
		press: (control, options) => press(core, actor, scope, control, options),
		previewSave(options = {}) {
			const acting = actingActor(actor, options);
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return { ok: false, reason: 'policy-pending' };
			}
			if (
				options.viewRevision !== undefined &&
				options.viewRevision !== (core.server?.revision ?? 'root')
			) {
				return { ok: false, reason: 'stale-view' };
			}
			const draft = options.draft ?? core.draft;
			const wrong = wrongSaveActor(draft, current, acting, options);
			if (wrong !== null) {
				return { ok: false, reason: wrong };
			}
			const planned = planSave(core, policy, current, new Map(draft), options);
			if (!planned.ok) {
				return planned;
			}
			const preview = previewSubmit(
				core,
				attachAdapters(planned.drafts, options.adapters),
				{
					actionAt: options.actionAt,
					actor: acting,
					env: planned.env,
					expectedRevision: planned.expectedRevision,
					explicitNotExpanding: planned.explicitNotExpanding,
					observed: planned.observed,
					scope,
					source: actingSource(options),
					surface: 'settings',
					views: planned.views,
				}
			);
			if (!preview.ok) {
				return preview;
			}
			const { gates } = preview;
			return { ...preview, has: (target) => hasIn(gates, target) };
		},
		get record() {
			return core.record;
		},
		registerIABVendorCheck(check) {
			core.iabVendorCheck = check;
			notify(core);
			return () => {
				if (core.iabVendorCheck === check) {
					core.iabVendorCheck = null;
					notify(core);
				}
			};
		},
		async save(options = {}) {
			const acting = actingActor(actor, options);
			const policy = policyOf();
			const current = envelopeFor(core, scope);
			if (policy === null || current === null) {
				return { ok: false, reason: 'policy-pending' };
			}
			const revision = core.server?.revision ?? 'root';
			if (
				options.viewRevision !== undefined &&
				options.viewRevision !== revision
			) {
				return { ok: false, reason: 'stale-view' };
			}
			const draft = options.draft ?? core.draft;
			const wrong = wrongSaveActor(draft, current, acting, options);
			if (wrong !== null) {
				return { ok: false, reason: wrong };
			}
			const submitted = new Map(draft);
			const planned = planSave(core, policy, current, submitted, options);
			if (!planned.ok) {
				return planned;
			}
			const result = await submit(
				core,
				attachAdapters(planned.drafts, options.adapters),
				{
					actionAt: options.actionAt,
					actor: acting,
					choiceMeta: {
						actionAt: options.actionAt ?? core.clock.wallMs(),
						choiceCategories: options.choiceCategories,
						controlKind: options.controlKind ?? 'save',
						explicitVendors:
							options.choiceCategories === undefined
								? explicitVendorDecisions(submitted, current, options)
								: undefined,
					},
					env: planned.env,
					expectedRevision: planned.expectedRevision,
					explicitNotExpanding: planned.explicitNotExpanding,
					observed: planned.observed,
					scope,
					source: actingSource(options),
					surface: 'settings',
					views: planned.views,
				}
			);
			// The staged draft survives a save that did not go through, so the person
			// can retry; an edit made while this save waited stays for the next one.
			if (result.ok && options.draft === undefined) {
				for (const [id, value] of submitted) {
					if (core.draft.get(id) === value) {
						core.draft.delete(id);
					}
				}
			}
			return result;
		},
		set(control, value) {
			core.draft.set(control, value);
		},
		async setAge(age) {
			if (age !== 'unknown' && !isV3AgeRange(age)) {
				throw new RangeError('Age must be whole years with a bound');
			}
			core.age = age;
			if (isPending(core)) {
				// `start()` asks for this age's view; gates published meanwhile close at once (§3.3).
				recompute(core);
			} else {
				await refresh(core);
			}
		},
		setChoicePurposes(purposes) {
			const next =
				purposes === undefined ? undefined : canonicalChoicePurposes(purposes);
			if (sameChoicePurposes(core.choicePurposes, next)) {
				return;
			}
			core.choicePurposes = next;
			core.envelopes.clear();
			recompute(core, { persist: false });
		},
		setCodeServices(services) {
			core.codeServices = services;
		},
		setExternalPermissions(permissions) {
			if (core.externalPermissions === null) {
				throw new Error(
					'Configure external consent authority before updating its permissions.'
				);
			}
			core.externalPermissions =
				normalizeSessionExternalPermissions(permissions);
			recompute(core, { persist: false });
		},
		async setLanguage(tag) {
			core.language = tag;
			if (!isPending(core)) {
				await refresh(core);
			}
		},
		setTerritory: core.transport?.setTerritory?.bind(core.transport),
		setWordingFormatter(format) {
			core.formatWording = format;
			notify(core);
		},
		slotText: (slot) => slotText(core, slot),
		get staleRejections() {
			return core.staleRejections;
		},
		start: () => start(core),
		get state() {
			return core.mirror;
		},
		get status() {
			return statusOf(core);
		},
		get subjectId() {
			return core.subjectId;
		},
		subscribe(listener) {
			core.listeners.add(listener);
			return () => core.listeners.delete(listener);
		},
		get view() {
			return core.view;
		},
	};
	if (core.options.consentSource !== undefined) {
		session.openPreferences = () =>
			core.options.consentSource?.openPreferences();
	}
	return session;
};
