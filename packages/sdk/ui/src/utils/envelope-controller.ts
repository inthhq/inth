/**
 * The behaviour every framework's stock UI shares on a contract-2 session
 * (impl/sdk.md §4.2–§4.6): the banner's once-per-page lifecycle, the
 * settings draft and the view it was made in, press routing, rights and
 * their two-step lift, persistent links, labelled rows, deliveries and
 * render-check binding. `getState()` is a pure projection of the session
 * and the controller's own state; timers, visibility and the viewport go
 * through a {@link SurfaceAdapter}. Frameworks wrap it in their own
 * reactivity and render its state, calling the actions each state carries.
 */

import { runFSM } from '@inth/sdk-core/runtime/fsm';

import { createDomAdapter } from './envelope-binding';
import {
	bindControllerControl,
	createControllerActions,
	createWatchArmer,
} from './envelope-controller-actions';
import {
	bannerMachine,
	createBannerLifecycle,
} from './envelope-controller-banner';
import { createDraftManager } from './envelope-controller-draft';
import {
	createStateProjector,
	isOwnConfirm,
} from './envelope-controller-projection';
import type {
	ControllerRuntime,
	ControllerSession,
	FirstPaintInput,
	SurfaceController,
	SurfaceControllerOptions,
	SurfacePressResult,
	SurfaceSource,
	SurfaceState,
	SurfaceView,
	SurfaceWatch,
	SurfaceWordingFormatter,
} from './envelope-controller-types';
import {
	createSurfaceText,
	isPhoneWidth,
	renderedContainerOf,
	resolveSurfaceLayout,
} from './envelope-surface';
import type {
	SurfaceContainer,
	SurfaceEnvelope,
	SurfaceLayout,
	SurfaceLayoutInput,
	SurfaceText,
} from './envelope-surface';
import { getTextDirection } from './text-direction';

export type {
	ControllerSession,
	FirstPaintInput,
	SurfaceBanner,
	SurfaceBoundActions,
	SurfaceCapture,
	SurfaceCarrier,
	SurfaceCodeVendor,
	SurfaceCodeVendorsController,
	SurfaceCodeVendorsTransaction,
	SurfaceConfirm,
	SurfaceController,
	SurfaceHost,
	SurfacePressOptions,
	SurfacePressResult,
	SurfaceRightEntry,
	SurfaceRowView,
	SurfaceSaveOptions,
	SurfaceSource,
	SurfaceState,
	SurfaceView,
	SurfaceWordingFormatter,
} from './envelope-controller-types';
export { CODE_VENDOR_SWITCH_KIND } from './envelope-controller-vendors';

/** First paint renders at this width on every runtime, server included. */
export const FIRST_PAINT_WIDTH = 1024;

// Typed here so the UI needs no Node types; bundlers replace the expression.
declare const process: { env: { NODE_ENV?: string } };

const isProduction = (): boolean => {
	try {
		return process.env.NODE_ENV === 'production';
	} catch {
		return false;
	}
};

let warnedPresentation = false;

/**
 * A policies session takes container, edge style and page blocking from
 * the policy; a host that passes any of them hears it once in development.
 */
export const warnIgnoredPresentation = function warnIgnoredPresentation(
	presentation: SurfaceLayoutInput['presentation']
): void {
	if (
		warnedPresentation ||
		(presentation?.container === undefined &&
			presentation?.edgeStyle === undefined &&
			presentation?.blockUntilChoice === undefined) ||
		isProduction()
	) {
		return;
	}
	warnedPresentation = true;
	console.warn(
		"[inth] A policies session takes its container, edge style and page blocking from the policy; `container`, `edgeStyle` and `blockUntilChoice` are ignored. Set page blocking with the policy's scroll lock, per region or as the site default."
	);
};

const loadFormatter = async (): Promise<SurfaceWordingFormatter> => {
	const { formatMessage } = await import('@inth/policy-packs/message');
	return (template, variables) => formatMessage(template, variables as never);
};

const createRuntime = function createRuntime(
	session: ControllerSession,
	options: SurfaceControllerOptions
): ControllerRuntime {
	return {
		adapter: options.adapter ?? createDomAdapter(),
		banner: runFSM(bannerMachine),
		cached: null,
		cachedFrom: null,
		codeVendorDraft: new Map(),
		codeVendorStagedAt: new Map(),
		confirm: null,
		confirmFrom: undefined,
		delivered: new Set(),
		dismissing: 0,
		disposed: false,
		draft: new Map(),
		draftView: null,
		edits: 0,
		formatterAsked: false,
		listeners: new Set(),
		local: 0,
		mountedBanners: 0,
		ownLiftView: undefined,
		prompts: 0,
		reported: new Set(),
		running: new Set(),
		seenDismissal: null,
		seenStaleRejections: session.staleRejections ?? 0,
		session,
		stagedAt: new Map(),
		staleNote: false,
		unsubscribe: null,
		viewSessionViews: new WeakMap(),
		watches: new Set(),
		width: options.viewportWidth ?? FIRST_PAINT_WIDTH,
	};
};

const createViewHelpers = function createViewHelpers(rt: ControllerRuntime) {
	const { adapter, reported, session, viewSessionViews } = rt;

	/** Reports a slot the pack did not send, once per page. */
	const reportMissing = function reportMissing(slot: string): void {
		const error = `${slot}: no pack wording for this slot`;
		if (!reported.has(error)) {
			reported.add(error);
			console.error(`@inth/sdk: ${error}; it renders empty.`);
		}
	};

	const textNow = (
		onMissing: (slot: string) => void = reportMissing
	): SurfaceText =>
		createSurfaceText(
			{
				language: session.view?.wording?.language ?? 'en',
				slotText: (slot) => session.slotText(slot),
				template: (slot) => {
					const row = session.view?.wording?.slots.find(([id]) => id === slot);
					return row ? { lang: row[3], locked: row[2], text: row[1] } : null;
				},
			},
			getTextDirection,
			onMissing
		);

	const viewOf = (env: SurfaceEnvelope, text: SurfaceText): SurfaceView => {
		const result: SurfaceView = {
			authority: session.subjectId ?? null,
			capture: session.capture(),
			container: env.container,
			envelope: env,
			language: text.language,
			policy: session.view?.policy.hash,
			revision: env.controls[0]?.viewRevision,
			wording: session.view?.wording?.templateSet,
		};
		viewSessionViews.set(result, session.view);
		return result;
	};

	const isViewCurrent = (shownIn: SurfaceView | null | undefined): boolean => {
		if (!shownIn || !session.envelope || !session.view) {
			return false;
		}
		if (
			viewSessionViews.has(shownIn) &&
			viewSessionViews.get(shownIn) !== session.view
		) {
			return false;
		}
		if (
			shownIn.envelope !== session.envelope ||
			shownIn.envelope.hash !== session.envelope.hash ||
			shownIn.policy !== session.view.policy.hash ||
			shownIn.authority !== (session.subjectId ?? null) ||
			shownIn.revision !== session.envelope.controls[0]?.viewRevision ||
			shownIn.wording !== session.view.wording?.templateSet
		) {
			return false;
		}
		if (
			shownIn.capture &&
			(shownIn.capture.envelope !== session.envelope ||
				shownIn.capture.envelope.hash !== session.envelope.hash)
		) {
			return false;
		}
		return true;
	};

	/** The layout `env` renders with: its own container, edge style and blocking, within the policy's limits. */
	const layoutOf = (env: SurfaceEnvelope): SurfaceLayout =>
		resolveSurfaceLayout(env, {
			iab:
				session.view?.policy.adapters?.some((a) => a.kind === 'iab-tcf') ===
				true,
			pageBlocking: session.view?.policy.duties?.pageBlocking,
		});

	/** The container on screen now, by the media query the stock banner picks its layout with. */
	const onScreen = function onScreen(view: SurfaceView): SurfaceContainer {
		const layout = layoutOf(view.envelope);
		const phone = adapter.narrow?.() ?? isPhoneWidth(rt.width);
		return renderedContainerOf(phone ? layout.phone : layout.desktop);
	};

	return {
		isViewCurrent,
		layoutOf,
		onScreen,
		reportMissing,
		textNow,
		viewOf,
	};
};

const sourceOf = (layer: 'first' | 'settings'): SurfaceSource =>
	layer === 'first' ? 'banner' : 'dialog';

export const createSurfaceController = function createSurfaceController(
	session: ControllerSession,
	options: SurfaceControllerOptions = {}
): SurfaceController {
	const rt = createRuntime(session, options);
	warnIgnoredPresentation(options.presentation);

	/** Takes a step back in core. The controller's own question has none there. */
	const cancelStep = (requestId: string): void => {
		if (!isOwnConfirm(requestId)) {
			session.cancel(requestId);
		}
	};

	const track = function track(cancel: () => void): () => void {
		const stop = () => {
			rt.running.delete(stop);
			cancel();
		};
		rt.running.add(stop);
		return stop;
	};

	const live =
		<T extends unknown[]>(run: (...args: T) => void) =>
		(...args: T): void => {
			if (!rt.disposed) {
				run(...args);
			}
		};

	const views = createViewHelpers(rt);
	let armWatch: (watch: SurfaceWatch) => void = () => undefined;
	let readState: () => SurfaceState = () => {
		throw new Error('SurfaceController state accessed before initialization');
	};
	let runPress: ReturnType<typeof createControllerActions>['press'] = () =>
		Promise.resolve({ ok: false, reason: 'disposed' });
	let buildBoundActions: ReturnType<
		typeof createControllerActions
	>['makeActions'] = () => {
		throw new Error('SurfaceController actions accessed before initialization');
	};
	let rebaseDraftFn: (env: SurfaceEnvelope | null) => void = () => undefined;

	const notify = function notify(): void {
		rt.local += 1;
		for (const watch of rt.watches) {
			armWatch(watch);
		}
		for (const listener of rt.listeners) {
			listener();
		}
	};

	const banner = createBannerLifecycle(rt, {
		cancelStep,
		notify,
		rebaseDraft: (env) => rebaseDraftFn(env),
		textNow: views.textNow,
		viewOf: views.viewOf,
	});

	const draft = createDraftManager(rt, {
		getState: () => readState(),
		notify,
		press: (control, pressOptions, view) =>
			runPress(control, pressOptions, view),
		textNow: views.textNow,
		viewOf: views.viewOf,
	});
	rebaseDraftFn = draft.rebaseDraft;

	const getState = createStateProjector(rt, {
		bannerPolicy: banner.bannerPolicy,
		layoutOf: views.layoutOf,
		makeActions: (layer, shownView, source) =>
			buildBoundActions(layer, shownView, source),
		reportMissing: views.reportMissing,
		textNow: views.textNow,
		viewOf: views.viewOf,
	});
	readState = getState;

	const actions = createControllerActions(rt, {
		banner,
		cancelStep,
		draft,
		getState,
		isViewCurrent: views.isViewCurrent,
		notify,
		onScreen: views.onScreen,
	});
	runPress = actions.press;
	buildBoundActions = actions.makeActions;
	armWatch = createWatchArmer(rt, getState);

	// The banner follows the session as it changes, read or not.
	banner.reconcile();
	const stopReconciling = session.subscribe(banner.reconcile);

	const setViewportWidth = function setViewportWidth(next: number): void {
		rt.width = next;
	};

	const setPresentation = function setPresentation(
		next: SurfaceLayoutInput['presentation']
	): void {
		warnIgnoredPresentation(next);
	};

	return {
		act: live((action, layer, host, view, source) => {
			void actions.actNow(action, layer, host, view, source ?? sourceOf(layer));
		}),
		bind: (control, element) =>
			bindControllerControl(session, control, element),
		cancelLift: live(() => {
			actions.dropConfirm();
			notify();
		}),
		close: live((view, source) =>
			actions.end('close', view, source ?? 'banner')
		),
		closeSettings: live((host) => {
			draft.discardDraft();
			host.closeSettings();
		}),
		confirmLift: actions.confirmLift,
		continue: live((view, source) =>
			actions.end('continue', view, source ?? 'banner')
		),
		dispose() {
			rt.disposed = true;
			stopReconciling();
			for (const watch of rt.watches) {
				watch.stop?.();
			}
			rt.watches.clear();
			for (const stop of [...rt.running]) {
				stop();
			}
			rt.unsubscribe?.();
			rt.unsubscribe = null;
			rt.listeners.clear();
		},
		getState,
		hideBanner: live(() => {
			if (rt.banner.matches('open')) {
				banner.moveBanner({
					by: 'dismissed',
					policy: banner.bannerPolicy(),
					type: 'end',
				});
				notify();
			}
		}),
		lift: live((control, right, view, source) =>
			actions.lift(control, right, view, source ?? 'dialog')
		),
		mountBanner() {
			if (rt.disposed) {
				return () => undefined;
			}
			const wasMounted = rt.mountedBanners > 0;
			rt.mountedBanners += 1;
			let released = false;
			if (!wasMounted) {
				notify();
			}
			return () => {
				if (released) {
					return;
				}
				released = true;
				const prevMounted = rt.mountedBanners > 0;
				rt.mountedBanners = Math.max(0, rt.mountedBanners - 1);
				if (!rt.disposed && prevMounted && rt.mountedBanners === 0) {
					notify();
				}
			};
		},
		observe(carrier, element, observeOptions = {}) {
			if (rt.disposed) {
				return () => undefined;
			}
			const watch: SurfaceWatch = {
				armed: null,
				carrier,
				code: observeOptions.code === true,
				element,
				stop: null,
			};
			rt.watches.add(watch);
			armWatch(watch);
			return () => {
				watch.stop?.();
				rt.watches.delete(watch);
			};
		},
		press: (control, pressOptions = {}, view = undefined) =>
			rt.disposed
				? Promise.resolve({ ok: false, reason: 'disposed' })
				: actions.press(control, pressOptions, view),
		pressRight: live((control, layer, host, right, view, source) =>
			actions.pressRight(
				control,
				layer,
				host,
				right,
				view,
				source ?? sourceOf(layer)
			)
		),
		replayTap: actions.replayTap,
		setPresentation: live(setPresentation),
		setViewportWidth: live(setViewportWidth),
		settingsOpened: live(() => {
			if (rt.formatterAsked || !session.setWordingFormatter) {
				return;
			}
			rt.formatterAsked = true;
			const load = async () => {
				try {
					const format = await (options.loadFormatter ?? loadFormatter)();
					if (!rt.disposed) {
						session.setWordingFormatter?.(format);
					}
				} catch (failure) {
					rt.formatterAsked = false;
					console.error(
						'@inth/sdk: the wording formatter failed to load; wording keeps plain substitution.',
						failure
					);
				}
			};
			void load();
		}),
		showBanner() {
			if (rt.disposed) {
				return false;
			}
			const env = session.envelope;
			if (env === null || env.firstLayer === 'none') {
				return false;
			}
			const policy = session.view?.policy.hash;
			if (rt.banner.matches('open') && banner.bannerPolicy() === policy) {
				return true;
			}
			banner.moveBanner({
				policy,
				shown: banner.snapshotBanner(env),
				type: 'open',
			});
			notify();
			return true;
		},
		subscribe(listener) {
			if (rt.disposed) {
				return () => undefined;
			}
			rt.listeners.add(listener);
			if (rt.unsubscribe === null) {
				const stopSession = session.subscribe(notify);
				const stopCodeVendors = session.codeVendors?.subscribe(notify);
				const measured = rt.adapter.viewportWidth();
				if (measured !== undefined) {
					rt.width = measured;
				}
				const stopViewport = track(rt.adapter.watchViewport(setViewportWidth));
				rt.unsubscribe = () => {
					stopSession();
					stopCodeVendors?.();
					stopViewport();
				};
			}
			return () => {
				rt.listeners.delete(listener);
				if (rt.listeners.size === 0) {
					rt.unsubscribe?.();
					rt.unsubscribe = null;
				}
			};
		},
		toggle: live((control, value, view, source) =>
			draft.toggle(control, value, view, source ?? 'dialog')
		),
	};
};

const refused = (): Promise<SurfacePressResult> =>
	Promise.resolve({ ok: false, reason: 'first-paint' });

/**
 * The state a server render paints from an envelope, with no session
 * (Astro, §4.2): the same projection the browser's controller starts with,
 * so hydration matches. Its actions record nothing.
 */
export const projectFirstPaint = function projectFirstPaint(
	input: FirstPaintInput
): SurfaceState {
	const slots = new Map(
		(input.view?.wording?.slots ?? []).map(([id, text, locked, lang]) => [
			id,
			{ lang, locked, text },
		])
	);
	const inert: ControllerSession = {
		acknowledge: refused,
		cancel: () => undefined,
		capture: () => null,
		confirm: refused,
		dismiss: refused,
		envelope: input.envelope,
		markDelivered: () => undefined,
		pendingLifts: [],
		press: refused,
		save: refused,
		slotText: input.slotText ?? ((slot) => slots.get(slot) ?? null),
		subjectId: input.subjectId,
		subscribe: () => () => undefined,
		view: input.view,
	};
	const controller = createSurfaceController(inert, {
		adapter: {
			observeVisible: () => () => undefined,
			schedule: () => () => undefined,
			viewportWidth: () => undefined,
			watchViewport: () => () => undefined,
		},
		presentation: input.presentation,
	});
	const state = controller.getState();
	controller.dispose();
	return state;
};
