/**
 * The Nuxt plugin's deferred consent shell before the policies session engine
 * has loaded.
 *
 * A server render already put the banner and its first-paint styles in the
 * HTML from `resolveFirstPaint()`. While waiting to load the engine chunk,
 * this shell projects `NuxtFirstPaint` into a stand-in kernel and first-paint
 * `SessionSurface` so the page hydrates identically with zero banner flash.
 * Once the engine loads (after priority images, on first input/scroll, or on
 * an early tap), it hands over seamlessly to the live session runtime.
 *
 * @packageDocumentation
 * @internal
 */

import { contractTwoHas } from '@inth/sdk/engine';
import type {
	ConsentSnapshot,
	HasTarget,
	KernelIABState,
	LegacyCondition,
} from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import { pendingBootSnapshot } from '@inth/sdk/runtime/deferred-boot';
import {
	EARLY_TAP_STYLE_ID,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import { createStandInKernel } from '@inth/sdk/runtime/stand-in-kernel';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import type { SurfaceHost } from '@inth/sdk/ui/utils/envelope-controller';
import { createHeldRightPresses } from '@inth/sdk/ui/utils/held-right-presses';
import {
	reuseDisplayData,
	snapshotToDisplayData,
	toKernelActiveUI,
	toVueActiveUI,
} from '@inth/vue/runtime/display-data.model.js';
import type { VueConsentDisplayData } from '@inth/vue/runtime/display-data.model.js';
import { applyDeferredFirstPaintToSnapshot } from '@inth/vue/runtime/first-paint-snapshot.model.js';
import type { NuxtFirstPaint } from '@inth/vue/runtime/first-paint-snapshot.model.js';
import type {
	SessionSurface,
	VueConsentSession,
} from '@inth/vue/runtime/session-surface.js';
import type {
	ConsentBannerView,
	RuntimeConsentConfig,
	VueConsentKernelContext,
} from '@inth/vue/runtime/vue-consent-kernel-context.model.js';
import type { RegisteredScripts } from '@inth/vue/runtime/with-registered-scripts.js';
import { computed, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';

import { createDeferredFirstPaintStub } from './first-paint-surface-stub';
import { scheduleDeferredEngine } from './schedule-deferred-engine';

/** Builds the engine's context once its chunk has loaded. @internal */
export type DeferredEngineFactory = () =>
	| Promise<VueConsentKernelContext>
	| VueConsentKernelContext;

/** @internal */
export interface DeferredContextOptions {
	/** The server first paint the page rendered from. */
	firstPaint: NuxtFirstPaint;
	config: () => RuntimeConsentConfig;
	loadEngine: () => Promise<DeferredEngineFactory>;
	/** Decides when the engine loads. A test seam. */
	schedule?: typeof scheduleDeferredEngine;
}

/**
 * Creates the deferred shell over `NuxtFirstPaint`. Provide it like the
 * engine's context; call `start()` once the app has mounted.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Cohesive shell, first-paint projection, and engine handover.
export const createDeferredContext = function createDeferredContext(
	options: DeferredContextOptions
): VueConsentKernelContext {
	let requestEngine: () => void = () => undefined;
	const registered = new Map<symbol, readonly Script[]>();

	const baseBoot = pendingBootSnapshot({
		consentCategories: options.config().consentCategories,
		gpc: options.firstPaint.payload.gpc,
		overrides:
			options.firstPaint.overrides || options.config().overrides
				? { ...options.firstPaint.overrides, ...options.config().overrides }
				: undefined,
	});
	const initialSnapshot = applyDeferredFirstPaintToSnapshot(
		baseBoot,
		options.firstPaint
	);

	const handle = createStandInKernel({
		requestEngine: () => requestEngine(),
		snapshot: initialSnapshot,
		webMCP: options.config().webMCP,
	});

	const snapshot = shallowRef(handle.kernel.getSnapshot());
	handle.kernel.subscribe((next) => {
		snapshot.value = next;
	});

	const engineRef = shallowRef<VueConsentKernelContext>();
	let engine: VueConsentKernelContext | undefined;
	let mounted = false;
	let active = true;
	let stopSchedule: (() => void) | undefined;

	const handovers = new Map<symbol, RegisteredScripts>();
	let cancelPendingInit: (() => void) | undefined;
	const startAndWaitForInit = (
		context: VueConsentKernelContext
	): Promise<void> => {
		if (options.config().enabled === false) {
			context.start();
			return Promise.resolve();
		}
		return new Promise<void>((resolve) => {
			let settled = false;
			let offApplied: () => void = () => undefined;
			let offError: () => void = () => undefined;
			const finish = () => {
				if (settled) {
					return;
				}
				settled = true;
				cancelPendingInit = undefined;
				offApplied();
				offError();
				resolve();
			};
			offApplied = context.kernel.events.on('init:applied', finish);
			offError = context.kernel.events.on('command:error', (event) => {
				if (event.command === 'init') {
					finish();
				}
			});
			cancelPendingInit = finish;
			context.start();
			if (context.kernel.getSnapshot().resolution.status !== 'unconfigured') {
				finish();
			}
		});
	};
	const buildEngine = async (): Promise<
		VueConsentKernelContext | undefined
	> => {
		const create = await options.loadEngine();
		if (!active) {
			return undefined;
		}
		const context = await create();
		if (!active) {
			context.dispose();
			return undefined;
		}
		engine = context;
		for (const [token, scripts] of registered) {
			handovers.set(token, context.registerScripts(scripts));
		}
		if (mounted) {
			await startAndWaitForInit(context);
			if (!active) {
				context.dispose();
				return undefined;
			}
		}
		handle.attach(context.kernel);
		engineRef.value = context;
		return context;
	};

	let loading: Promise<VueConsentKernelContext | undefined> | undefined;
	const loadEngine = (): Promise<VueConsentKernelContext | undefined> => {
		if (engine) {
			return Promise.resolve(engine);
		}
		loading ??= (async () => {
			try {
				return await buildEngine();
			} catch (error) {
				console.error('[inth] The consent engine failed to load.', error);
				if (handle.attached()) {
					return engine;
				}
				engine = undefined;
				loading = undefined;
				if (typeof document !== 'undefined') {
					document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
				}
				handle.fail(error);
				return undefined;
			}
		})();
		return loading;
	};
	requestEngine = () => {
		void loadEngine();
	};

	const activeUI = computed<ConsentActiveUI>({
		get: () => toVueActiveUI(snapshot.value.activeUI),
		set: (value) => {
			if (engine) {
				engine.activeUI.value = value;
				if (handle.attached()) {
					return;
				}
			}
			showConsentSurface(handle.kernel, toKernelActiveUI(value));
		},
	});
	const iabState = computed<Readonly<KernelIABState> | null>(
		() => engineRef.value?.iabState.value ?? null
	);
	const init = computed<VueConsentDisplayData | undefined>((previous) =>
		reuseDisplayData(
			snapshotToDisplayData(snapshot.value, iabState.value),
			previous
		)
	);
	const storedConsent = computed(() => snapshot.value.explicitChoice);
	const promptPending = shallowRef(false);

	const host: SurfaceHost = {
		closeSettings: () => {
			activeUI.value = null;
		},
		openSettings: () => {
			activeUI.value = 'dialog';
		},
	};
	// A right pressed on the first paint records nothing there: it starts
	// the engine and waits for its surface, which presses it once it has an
	// envelope (or holds it, while it still shows its own first paint).
	const heldRights = createHeldRightPresses({
		onHold: () => {
			requestEngine();
			heldRights.replay(engineRef.value?.sessionSurface.value);
		},
	});
	const stopHandingRights = watch(
		() => engineRef.value?.sessionSurface.value,
		(surface) => heldRights.replay(surface)
	);
	const firstPaintSurface = createDeferredFirstPaintStub({
		firstPaint: options.firstPaint,
		heldRights,
		host,
		initialSnapshot,
		onWake: () => requestEngine(),
	});

	const sessionSurface = computed<SessionSurface | null>(() => {
		if (engineRef.value) {
			return engineRef.value.sessionSurface.value;
		}
		return snapshot.value.activeUI === 'banner'
			? firstPaintSurface
			: { ...firstPaintSurface, banner: null };
	});
	const session = computed<VueConsentSession | null>(
		() => engineRef.value?.session.value ?? null
	);

	const routeTap = (): void => {
		if ((earlyTapQueue()?.taps ?? []).length === 0) {
			return;
		}
		requestEngine();
	};

	// The stock banner hydrates against the server's first paint, then reads
	// the live session surface once hydrated.
	const released = ref(false);
	let hydrated = false;
	let holds = 0;
	const release = () => {
		if (hydrated && holds === 0) {
			released.value = true;
		}
	};
	const viewSnapshot = computed(() =>
		released.value ? snapshot.value : initialSnapshot
	);
	const viewActiveUI = computed<ConsentActiveUI>({
		get: () => toVueActiveUI(viewSnapshot.value.activeUI),
		set: (value) => {
			activeUI.value = value;
		},
	});
	const viewInit = computed<VueConsentDisplayData | undefined>((previous) =>
		reuseDisplayData(snapshotToDisplayData(viewSnapshot.value), previous)
	);
	const viewStoredConsent = computed(() => viewSnapshot.value.explicitChoice);
	const viewSessionSurface = computed<SessionSurface | null>(() =>
		released.value
			? sessionSurface.value
			: (engineRef.value?.firstPaintSurface ?? firstPaintSurface)
	);

	const context: VueConsentKernelContext = {
		activeUI,
		clearRecords: () => {
			if (engine) {
				engine.clearRecords();
				return;
			}
			// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
			void loadEngine().then((attached) => attached?.clearRecords());
		},
		dispose() {
			active = false;
			cancelPendingInit?.();
			stopSchedule?.();
			stopHandingRights();
			handle.dispose();
			engine?.dispose();
		},
		experimentDefinition: options.config().experiment,
		get iab() {
			return engineRef.value?.iab;
		},
		set iab(value) {
			if (engineRef.value) {
				engineRef.value.iab = value;
			}
		},
		iabState,
		iabUnavailable: computed(
			() => engineRef.value?.iabUnavailable.value ?? false
		),
		init,
		kernel: handle.kernel,
		ownsKernel: true,
		promptPending,
		// oxlint-disable-next-line promise/prefer-await-to-then -- Settles once attached.
		ready: handle.ready.then(() => undefined),
		registerScripts(scripts) {
			if (engine) {
				return engine.registerScripts(scripts);
			}
			const token = Symbol('registered scripts');
			registered.set(token, scripts);
			const wake = (): void => {
				const current = handle.kernel.getSnapshot();
				const own = registered.get(token) ?? [];
				if (
					own.some(
						(script) =>
							script.alwaysLoad === true ||
							(script.category !== undefined &&
								contractTwoHas(
									current,
									script.category as HasTarget | LegacyCondition
								))
					)
				) {
					requestEngine();
				}
			};
			wake();
			return {
				dispose: () => {
					registered.delete(token);
					const handed = handovers.get(token);
					handovers.delete(token);
					handed?.dispose();
				},
				update: (next) => {
					if (!registered.has(token)) {
						return;
					}
					registered.set(token, next);
					const handed = handovers.get(token);
					if (handed) {
						handed.update(next);
						return;
					}
					wake();
				},
			};
		},
		get runtime(): ConsentRuntime | undefined {
			return engineRef.value?.runtime;
		},
		session,
		sessionSurface,
		setLanguage(language) {
			if (engine) {
				engine.setLanguage(language);
				return;
			}
			// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
			void loadEngine().then((attached) => attached?.setLanguage(language));
		},
		setOverrides(overrides) {
			if (engine) {
				engine.setOverrides(overrides);
				return;
			}
			// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
			void loadEngine().then((attached) => attached?.setOverrides(overrides));
		},
		snapshot,
		start() {
			if (mounted || !active) {
				return;
			}
			mounted = true;
			stopSchedule = (options.schedule ?? scheduleDeferredEngine)(
				() => requestEngine(),
				routeTap
			);
			engine?.start();
		},
		storedConsent,
		update(next) {
			engine?.update(next);
		},
	};
	const viewContext = Object.create(context, {
		activeUI: { value: viewActiveUI },
		init: { value: viewInit },
		sessionSurface: { value: viewSessionSurface },
		snapshot: { value: viewSnapshot },
		storedConsent: { value: viewStoredConsent },
	}) as VueConsentKernelContext;
	const bannerView: ConsentBannerView = {
		activeUI: viewActiveUI,
		context: viewContext,
		hold: () => {
			if (released.value) {
				return () => undefined;
			}
			holds += 1;
			let held = true;
			return () => {
				if (held) {
					held = false;
					holds -= 1;
					release();
				}
			};
		},
		hydrated: () => {
			hydrated = true;
			release();
		},
		init: viewInit,
		ready: handle.ready,
		sessionSurface: viewSessionSurface,
		snapshot: viewSnapshot as Readonly<Ref<ConsentSnapshot>>,
		storedConsent: viewStoredConsent,
	};
	context.bannerView = bannerView;
	return context;
};
