import {
	readSessionHandoff,
	setSessionHandoff,
} from '@inth/sdk-core/iab-support';

import { bindControl } from './envelope-binding';
import type { BannerLifecycle } from './envelope-controller-banner';
import { buildBulkDraft } from './envelope-controller-draft';
import type { DraftManager } from './envelope-controller-draft';
import {
	confirmNowOf,
	isOwnConfirm,
	OWN_CONFIRM,
	OWN_CONFIRM_MS,
} from './envelope-controller-projection';
import type {
	ControllerRuntime,
	ControllerSession,
	SurfaceBoundActions,
	SurfaceHost,
	SurfacePressOptions,
	SurfacePressResult,
	SurfaceSaveOptions,
	SurfaceSource,
	SurfaceState,
	SurfaceView,
	SurfaceWatch,
} from './envelope-controller-types';
import {
	activeCodeVendorDecisions,
	checkedPurposesOf,
	CODE_VENDOR_CONTROL_PREFIX,
	eligibleCodeVendors,
	refusedSetOf,
	rowsWithCodeVendors,
} from './envelope-controller-vendors';
import { ACCEPT_ALL_CONTROL, REJECT_ALL_CONTROL } from './envelope-surface';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceContainer,
} from './envelope-surface';

const ANSWERS_FIRST_LAYER = new Set(['accept-all', 'reject-all']);

const RENDERED_ON_MOUNT_CARRIERS = new Set<CarrierId>(['noticeAtCollection']);

const carriedBy = (state: SurfaceState, carrier: CarrierId) =>
	carrier === 'firstLayer' || carrier.startsWith('objection:')
		? state.banner?.carriers[carrier]
		: state.carriers[carrier];

export const createWatchArmer = (
	rt: ControllerRuntime,
	getState: () => SurfaceState
): ((watch: SurfaceWatch) => void) =>
	function arm(watch: SurfaceWatch): void {
		const seen = carriedBy(getState(), watch.carrier);
		const owed =
			seen && !watch.code && seen.missing.length === 0
				? seen.targets.filter((t) => !rt.delivered.has(t))
				: [];
		const key = owed.length > 0 ? owed.join('\n') : null;
		if (key === watch.armed && (key === null || watch.stop)) {
			return;
		}
		watch.stop?.();
		watch.stop = null;
		watch.armed = key;
		if (key === null) {
			return;
		}
		const observe =
			RENDERED_ON_MOUNT_CARRIERS.has(watch.carrier) &&
			rt.adapter.observeRendered
				? rt.adapter.observeRendered
				: rt.adapter.observeVisible;
		watch.stop = observe(watch.element, () => {
			watch.stop = null;
			watch.armed = null;
			// At the frame: deliver only what the carrier still renders.
			const still = carriedBy(getState(), watch.carrier);
			if (!still || still.missing.length > 0) {
				return;
			}
			for (const target of owed) {
				if (still.targets.includes(target) && !rt.delivered.has(target)) {
					rt.delivered.add(target);
					rt.session.markDelivered(target);
				}
			}
		});
	};

export const bindControllerControl = (
	session: ControllerSession,
	control: string,
	element: Element
): (() => void) => {
	if (
		control.startsWith(CODE_VENDOR_CONTROL_PREFIX) ||
		((control === ACCEPT_ALL_CONTROL || control === REJECT_ALL_CONTROL) &&
			session.envelope?.controls.some((c) => c.id === control) !== true)
	) {
		element.setAttribute('data-inth-control', control);
		return () => undefined;
	}
	return bindControl(session, control, element);
};

export interface ControllerActions {
	readonly actNow: (
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view: SurfaceView | null | undefined,
		source: SurfaceSource,
		actionAt?: number
	) => Promise<boolean>;
	readonly confirmOptBackIn: (
		source?: SurfaceSource
	) => Promise<SurfacePressResult>;
	readonly dropConfirm: () => boolean;
	readonly end: (
		how: 'close' | 'continue',
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	) => void;
	readonly lift: (
		control: string,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	) => void;
	readonly makeActions: (
		layer: 'first' | 'settings',
		shownView: () => SurfaceView | null,
		source: SurfaceSource
	) => SurfaceBoundActions;
	readonly press: (
		control: string,
		pressOptions: SurfacePressOptions,
		view: SurfaceView | null | undefined
	) => Promise<SurfacePressResult>;
	readonly pressRight: (
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	) => void;
	readonly replayTap: (
		tap: { action: string; at: number; prompt: string | null },
		host: SurfaceHost
	) => boolean;
}

export const createControllerActions = function createControllerActions(
	rt: ControllerRuntime,
	deps: {
		readonly banner: BannerLifecycle;
		readonly cancelStep: (requestId: string) => void;
		readonly draft: DraftManager;
		readonly getState: () => SurfaceState;
		readonly isViewCurrent: (
			shownIn: SurfaceView | null | undefined
		) => boolean;
		readonly notify: () => void;
		readonly onScreen: (view: SurfaceView) => SurfaceContainer;
	}
): ControllerActions {
	const { session } = rt;

	const live =
		<T extends unknown[]>(run: (...args: T) => void) =>
		(...args: T): void => {
			if (!rt.disposed) {
				run(...args);
			}
		};

	/** Takes back a lift's open question, unconfirmed; whether one was open. */
	const dropConfirm = function dropConfirm(): boolean {
		if (!rt.confirm) {
			return false;
		}
		deps.cancelStep(rt.confirm.requestId);
		rt.confirm = null;
		rt.confirmFrom = undefined;
		return true;
	};

	/**
	 * Core refused a choice made in a view that changed (§3.4 rule 3): show
	 * the current one, keep only edits to controls that did not change, and
	 * say so. Nothing retries with the old view.
	 */
	const rebase = function rebase(): void {
		const env = session.envelope;
		if (rt.banner.matches('open')) {
			if (env === null || env.firstLayer === 'none') {
				// Its open question goes with it, taken back at once.
				if (rt.confirmFrom === 'banner') {
					dropConfirm();
				}
				deps.banner.moveBanner({
					policy: deps.banner.bannerPolicy(),
					type: 'end',
				});
			} else {
				deps.banner.moveBanner({
					policy: deps.banner.bannerPolicy(),
					shown: deps.banner.snapshotBanner(env),
					type: 'open',
				});
			}
		}
		deps.draft.rebaseDraft(env);
		rt.staleNote = true;
		deps.notify();
	};

	/** What every act carries: the view it was made in and the container on screen (§3.4 rule 3, §4.3). */
	const stamp = function stamp(
		view: SurfaceView | null | undefined
	): SurfacePressOptions {
		const shownIn = view ?? deps.getState().view;
		if (!shownIn) {
			return {};
		}
		const out: SurfacePressOptions = { container: deps.onScreen(shownIn) };
		if (shownIn.capture) {
			out.view = shownIn.capture;
		}
		return out;
	};

	const settled = async function settled<T extends SurfacePressResult>(
		result: Promise<T>
	): Promise<T> {
		const out = await result;
		if (!rt.disposed && !out.ok && out.reason === 'stale-view') {
			rebase();
		} else if (!rt.disposed && out.ok && rt.staleNote) {
			rt.staleNote = false;
			deps.notify();
		}
		return out;
	};

	const openConfirm = function openConfirm(
		control: string,
		right: string | undefined,
		step: { requestId: string; expiresAt: string },
		source: SurfaceSource | undefined
	): void {
		// A question another surface has open is never the banner's for
		// asking again: only the banner's own ends with the prompt.
		if (rt.confirm?.requestId !== step.requestId || source !== 'banner') {
			rt.confirmFrom = source;
		}
		rt.confirm = {
			control,
			deadline: Date.parse(step.expiresAt),
			// Asked for again while its confirmation is open: a nudge.
			nudges:
				rt.confirm?.requestId === step.requestId ? rt.confirm.nudges + 1 : 0,
			requestId: step.requestId,
			right,
		};
		deps.notify();
	};

	const press = async function press(
		control: string,
		pressOptions: SurfacePressOptions,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		const shownIn = (view ?? deps.getState().view)?.envelope;
		const entry = shownIn?.controls.find((c) => c.id === control);
		const asked = rt.prompts;
		const pressedUnder = session.view?.policy.hash;
		const result = await settled(
			session.press(control, { ...stamp(view), ...pressOptions })
		);
		if (rt.disposed) {
			return result;
		}
		if (result.ok && result.confirmationRequired) {
			// A policy that changed meanwhile has ended the banner that asked,
			// read yet or not.
			deps.banner.reconcile();
			if (rt.confirm?.requestId === result.confirmationRequired.requestId) {
				// Already open, asked on two surfaces: a banner's answer never
				// takes the question back from another surface, and another
				// surface's makes it its own, whichever comes first.
				if (pressOptions.source !== 'banner') {
					rt.confirmFrom = pressOptions.source;
				}
			} else if (pressOptions.source === 'banner' && rt.prompts !== asked) {
				// The prompt that asked ended before core answered: its
				// question is not put to anyone, and the lift stays unconfirmed.
				session.cancel(result.confirmationRequired.requestId);
			} else {
				openConfirm(
					control,
					pressOptions.right,
					result.confirmationRequired,
					pressOptions.source
				);
			}
		}
		if (result.ok && entry && ANSWERS_FIRST_LAYER.has(entry.kind)) {
			deps.banner.answered('answered', pressedUnder);
		}
		return result;
	};

	const settle = async function settle(
		result: Promise<SurfacePressResult>,
		host: SurfaceHost
	): Promise<boolean> {
		const pressedAt = rt.edits;
		const savedUnder = session.view?.policy.hash;
		const { ok } = await result;
		if (!ok || rt.disposed) {
			return false;
		}
		deps.draft.dropStagedUpTo(pressedAt);
		host.closeSettings();
		deps.banner.answered('answered', savedUnder);
		// The host may end the session as it closes its settings.
		return !rt.disposed;
	};

	const save = async function save(
		source: SurfaceSource,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		const targetView = rt.draftView ?? view;
		const saveEnv = targetView?.envelope ?? session.envelope;
		const codeVendors = eligibleCodeVendors(session, saveEnv);
		const codeVendorsById = new Map(
			codeVendors.map((vendor) => [vendor.id, vendor])
		);
		const refusedSet = refusedSetOf(session);
		const saveRows = rowsWithCodeVendors({
			codeVendorDraft: rt.codeVendorDraft,
			codeVendors,
			draft: rt.draft,
			env: saveEnv,
			refusedSet,
		});
		const codeDecisions = activeCodeVendorDecisions(
			rt.codeVendorDraft,
			codeVendorsById,
			checkedPurposesOf(saveRows),
			refusedSet
		);
		const hasEnvelopeWork =
			rt.draft.size > 0 ||
			(session.canSave !== undefined &&
				session.canSave({
					draft: rt.draft,
					view: targetView?.capture ?? undefined,
				}));
		const prepared =
			codeDecisions.size > 0 && session.codeVendors
				? session.codeVendors.prepareSave(codeDecisions)
				: null;
		if (!hasEnvelopeWork && prepared) {
			if (targetView && session.envelope && !deps.isViewCurrent(targetView)) {
				prepared.rollback();
				return settled(
					Promise.resolve<SurfacePressResult>({
						ok: false,
						reason: 'stale-view',
					})
				);
			}
			prepared.commit();
			return { ok: true };
		}
		let committed = false;
		try {
			// The draft keeps the view of its first edit; a retry sends the same,
			// until core refuses it as stale and the draft is rebased.
			// Settings showing a choice an agent prepared: the Save is the
			// person's, the preparation the agent's.
			const handoff = readSessionHandoff(session);
			const result = await settled(
				session.save({
					...stamp(targetView),
					draft: new Map(rt.draft),
					...(handoff !== null && { preparedBy: 'agent' as const }),
					source,
				})
			);
			if (result.ok) {
				prepared?.commit();
				committed = true;
				setSessionHandoff(session, null);
			}
			return result;
		} finally {
			if (!committed) {
				prepared?.rollback();
			}
		}
	};

	const bulkSaveSettings = async function bulkSaveSettings(
		value: boolean,
		source: SurfaceSource,
		view: SurfaceView | null | undefined,
		actionAt?: number
	): Promise<SurfacePressResult> {
		const shownIn = view ?? deps.getState().view;
		const bulkDraft = buildBulkDraft(shownIn, value);
		const viewIsCurrent = deps.isViewCurrent(shownIn);
		if (shownIn && session.envelope && !viewIsCurrent) {
			return settled(
				Promise.resolve<SurfacePressResult>({
					ok: false,
					reason: 'stale-view',
				})
			);
		}
		const prepared = session.codeVendors?.prepareClear() ?? null;
		const hasEnvelopeWork =
			session.canSave === undefined
				? bulkDraft.size > 0
				: session.canSave({
						draft: bulkDraft,
						view: shownIn?.capture ?? undefined,
					});
		if (!hasEnvelopeWork && viewIsCurrent) {
			prepared?.commit();
			return { ok: true };
		}
		const saveOptions: SurfaceSaveOptions = {
			...stamp(shownIn),
			draft: bulkDraft,
			source,
		};
		if (actionAt !== undefined) {
			saveOptions.actionAt = actionAt;
		}
		let committed = false;
		try {
			const result = await settled(session.save(saveOptions));
			if (result.ok) {
				prepared?.commit();
				committed = true;
			}
			return result;
		} finally {
			if (!committed) {
				prepared?.rollback();
			}
		}
	};

	// Acknowledge and close only end the prompt (§4.6): once delivery has
	// answered the first layer they have nothing to record, and still close it.
	const after = async function after(
		result: Promise<SurfacePressResult>,
		by: 'answered' | 'dismissed' = 'answered'
	): Promise<boolean> {
		const pressedAt = rt.edits;
		const endedUnder = session.view?.policy.hash;
		const out = await settled(result);
		const ended =
			!rt.disposed && (out.ok || session.envelope?.firstLayer === 'none');
		if (!ended) {
			return false;
		}
		// Ending the prompt saves nothing: the switches staged when it was
		// pressed are dropped, and a lift the prompt asked about stays
		// unconfirmed, whichever answer came first (§3.4, §10.7). A switch
		// staged since, and a question asked on another surface, were made
		// in the dialog (opened while core answered) and stay.
		const asked = rt.confirmFrom === 'banner' && dropConfirm();
		let dropped = false;
		for (const [id, edit] of rt.stagedAt) {
			if (edit.at <= pressedAt) {
				rt.draft.delete(id);
				rt.stagedAt.delete(id);
				dropped = true;
			}
		}
		for (const [id, at] of rt.codeVendorStagedAt) {
			if (at <= pressedAt) {
				rt.codeVendorDraft.delete(id);
				rt.codeVendorStagedAt.delete(id);
				dropped = true;
			}
		}
		if (rt.draft.size === 0 && rt.codeVendorDraft.size === 0) {
			deps.draft.discardDraft();
		} else if (dropped) {
			// What is left keeps the view it was staged in (the earliest, as
			// a draft does), so core still refuses it when a choice changed
			// since: this dismissal's own refusals included (§3.4 rule 3).
			const [first] = [...rt.stagedAt.values()].sort((a, b) => a.at - b.at);
			rt.draftView = first?.view ?? null;
		}
		deps.banner.answered(by, endedUnder);
		if (asked || dropped) {
			deps.notify();
		}
		// A subscriber may end the session as the banner goes.
		return !rt.disposed;
	};

	const bannerView = (view: SurfaceView | null | undefined) =>
		view ?? deps.getState().banner?.view ?? deps.getState().view;

	const actOnSettings = (input: {
		readonly action: SurfaceAction;
		readonly actionAt: number | undefined;
		readonly host: SurfaceHost;
		readonly id: string;
		readonly source: SurfaceSource;
		readonly state: SurfaceState;
		readonly view: SurfaceView | null | undefined;
	}): Promise<boolean> => {
		const shownIn = input.view ?? input.state.view;
		const inEnvelope =
			shownIn?.envelope.controls.some((c) => c.id === input.id) === true;
		if (
			!inEnvelope &&
			(input.action === 'accept' || input.action === 'reject')
		) {
			return settle(
				bulkSaveSettings(
					input.action === 'accept',
					input.source,
					input.view,
					input.actionAt
				),
				input.host
			);
		}
		const at = input.actionAt === undefined ? {} : { actionAt: input.actionAt };
		return settle(
			press(input.id, { source: input.source, ...at }, input.view),
			input.host
		);
	};

	/**
	 * A footer action. Everything up to core's answer runs at once, as the
	 * press it is; the promise resolves whether the action was recorded.
	 */
	const act = async function act(
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view: SurfaceView | null | undefined,
		source: SurfaceSource,
		actionAt?: number
	): Promise<boolean> {
		const state = deps.getState();
		const actions = layer === 'first' ? state.first : state.settings;
		const id = actions?.controls[action];
		const at = actionAt === undefined ? {} : { actionAt };
		if (action === 'customize') {
			host.openSettings();
			// The host may end the session as it opens its settings.
			if (rt.disposed || id === undefined) {
				return !rt.disposed;
			}
			const opened = await press(id, { source, ...at }, view);
			return opened.ok && !rt.disposed;
		}
		if (action === 'save') {
			return settle(save(source, view), host);
		}
		if (action === 'accept' || action === 'reject') {
			// Accept all and Reject all are the person's own choice: they end
			// any choice an agent prepared.
			setSessionHandoff(session, null);
		}
		if (action === 'dismiss') {
			const shownIn = bannerView(view);
			const shown = shownIn?.envelope.controls.find(
				(c) => c.kind === 'acknowledge'
			);
			const acknowledged: Parameters<ControllerSession['acknowledge']>[0] = {
				source,
				...stamp(shownIn),
				...at,
			};
			if (shown?.notice) {
				acknowledged.notice = shown.notice.id;
			}
			return after(session.acknowledge(acknowledged));
		}
		if (id === undefined) {
			return false;
		}
		if (layer === 'settings') {
			return actOnSettings({
				action,
				actionAt,
				host,
				id,
				source,
				state,
				view,
			});
		}
		const result = await press(id, { source, ...at }, view);
		return result.ok && !rt.disposed;
	};

	/**
	 * {@link act} for a caller that does not wait: a failure is core's to
	 * report, never an unhandled rejection here.
	 */
	const actNow = async function actNow(
		...args: Parameters<typeof act>
	): Promise<boolean> {
		try {
			return await act(...args);
		} catch {
			return false;
		}
	};

	const pressRight = function pressRight(
		control: string,
		_layer: 'first' | 'settings',
		host: SurfaceHost,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const entry = (view ?? deps.getState().view)?.envelope.controls.find(
			(c) => c.id === control
		);
		if (right === undefined && (entry?.rights?.length ?? 0) > 1) {
			host.openSettings();
			return;
		}
		void press(control, right ? { right, source } : { source }, view);
	};

	const lift = function lift(
		control: string,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const rights =
			right === undefined
				? deps
						.getState()
						.rightEntries.filter(
							(entry) => entry.control.id === control && entry.exercised
						)
						.map((entry) => entry.right)
				: [right];
		if (rights.some((id) => session.liftRefusal?.(id) !== undefined)) {
			// Shown disabled with its reason. The session refuses it too.
			return;
		}
		const step = session.pendingOptBackIns.find(
			(p) => p.control === control && (right === undefined || p.right === right)
		);
		if (step) {
			// Step 1 is still open in core: only its confirmation completes the lift.
			openConfirm(control, right, step, source);
			return;
		}
		const policyRights = session.view?.policy.rights ?? [];
		const coreAsks =
			rights.length > 0 &&
			rights.every((id) =>
				policyRights.some((r) => r.id === id && r.twoStepOptBackIn === true)
			);
		if (coreAsks) {
			// Core records step 1 and asks for the confirmation (§10.7).
			void press(
				control,
				right ? { lift: true, right, source } : { lift: true, source },
				view
			);
			return;
		}
		// Every "allow again" is confirmed. Core does not ask for this right,
		// so the controller does, and sends the lift on the confirmation.
		rt.ownLiftView = view;
		openConfirm(
			control,
			right,
			{
				expiresAt: new Date(Date.now() + OWN_CONFIRM_MS).toISOString(),
				requestId: `${OWN_CONFIRM}${control}:${right ?? ''}`,
			},
			source
		);
	};

	const confirmOptBackIn = async function confirmOptBackIn(
		source: SurfaceSource = 'dialog'
	): Promise<SurfacePressResult> {
		const open = confirmNowOf(rt);
		if (rt.disposed || !open) {
			return { ok: false, reason: 'not-in-envelope' };
		}
		if (isOwnConfirm(open.requestId)) {
			// The controller's own question: the lift is sent now.
			const view = rt.ownLiftView;
			rt.confirm = null;
			rt.confirmFrom = undefined;
			rt.ownLiftView = undefined;
			deps.notify();
			return press(
				open.control,
				open.right === undefined
					? { lift: true, source }
					: { lift: true, right: open.right, source },
				view
			);
		}
		const result = await session.confirm(open.requestId, { source });
		if (
			!rt.disposed &&
			rt.confirm === open &&
			(result.ok || result.reason === 'step-expired')
		) {
			rt.confirm = null;
			deps.notify();
		}
		return result;
	};

	/** Close or Continue; whether it ended the prompt. A failure is core's to report. */
	const ended = async function ended(
		how: 'close' | 'continue',
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): Promise<boolean> {
		rt.dismissing += 1;
		try {
			return await after(
				session.dismiss(how, { source, ...stamp(bannerView(view)) }),
				'dismissed'
			);
		} catch {
			return false;
		} finally {
			rt.dismissing -= 1;
		}
	};

	const end = function end(
		how: 'close' | 'continue',
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		void ended(how, view, source);
	};

	// Bound in `compute()`, called only once a state is read.
	const makeActions = function makeActions(
		layer: 'first' | 'settings',
		shownView: () => SurfaceView | null,
		source: SurfaceSource
	): SurfaceBoundActions {
		const current = () => deps.getState().view;
		// A banner objection switch shows the current value and presses from it (B1).
		const viewFor = (control: string) => {
			const kind = current()?.envelope.controls.find(
				(c) => c.id === control
			)?.kind;
			return layer === 'first' && kind === 'objection-switch'
				? current()
				: shownView();
		};
		const actions: SurfaceBoundActions = {
			act: live((action, host) => {
				void actNow(action, layer, host, shownView(), source);
			}),
			// Never rejects: a failure is an action that was not recorded.
			acted: (action, host) =>
				rt.disposed
					? Promise.resolve(false)
					: actNow(action, layer, host, shownView(), source),
			as: (next) => makeActions(layer, shownView, next),
			close: live(() => end('close', shownView(), source)),
			closed: () =>
				rt.disposed
					? Promise.resolve(false)
					: ended('close', shownView(), source),
			continue: live(() => end('continue', shownView(), source)),
			lift: live((control, right) => lift(control, right, shownView(), source)),
			press: (control, pressOptions = {}) =>
				rt.disposed
					? Promise.resolve({ ok: false, reason: 'disposed' })
					: press(control, { ...pressOptions, source }, viewFor(control)),
			pressRight: live((control, host, right) =>
				pressRight(control, layer, host, right, shownView(), source)
			),
			source,
			toggle: live((control, value) =>
				deps.draft.toggle(control, value, shownView(), source)
			),
		};
		return actions;
	};

	const replayTap = function replayTap(
		tap: { action: string; at: number; prompt: string | null },
		host: SurfaceHost
	): boolean {
		const state = deps.getState();
		const shown = state.banner;
		// A tap counts only on the banner whose envelope (or build-time static
		// banner policy hash) it was made on.
		const policyHash = shown?.view.policy;
		if (
			rt.disposed ||
			!shown ||
			(tap.prompt !== shown.view.envelope.hash &&
				!(policyHash && tap.prompt === policyHash))
		) {
			return false;
		}
		if (tap.action === 'close') {
			if (!shown.close) {
				return false;
			}
			void ended('close', shown.view, 'banner');
			return true;
		}
		const action = (
			{
				accept: 'accept',
				customize: 'customize',
				dismiss: 'dismiss',
				reject: 'reject',
			} as const
		)[tap.action as 'accept'];
		if (action === undefined) {
			return false;
		}
		// A side Drawer shows the settings footer from first paint: a tap
		// on a choice only that footer has replays there.
		const onSettings =
			(action === 'accept' || action === 'reject') &&
			state.first?.controls[action] === undefined &&
			state.settings?.controls[action] !== undefined;
		void actNow(
			action,
			onSettings ? 'settings' : 'first',
			host,
			shown.view,
			'banner',
			tap.at
		);
		return true;
	};

	return {
		actNow,
		confirmOptBackIn,
		dropConfirm,
		end,
		lift,
		makeActions,
		press,
		pressRight,
		replayTap,
	};
};
