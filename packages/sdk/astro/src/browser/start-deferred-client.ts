/**
 * The first-load half of the page's consent client.
 *
 * The consent engine (`virtual:inth/engine`) is not in the page's first-load
 * JavaScript. The page script starts this shell instead, reading the session
 * first-paint data from `<script type="application/json" data-inth-boot>` and
 * loading the engine with `import()`:
 *
 * - For a visitor the server-rendered banner asks to choose, with no optional
 *   gate open and nothing that needs the engine immediately, the engine loads
 *   after priority images, on first interaction outside the banner, on a tap
 *   on one of the banner's buttons, on a held early tap, on dialog intent, or
 *   after 10 seconds. Once the engine loads, `attachSessionSurfaces` replays
 *   any held tap on the matching envelope.
 * - While the engine has not loaded yet, `getConsentClient()`, `has()`,
 *   `getConsent()`, and `subscribe()` answer from the server's first-paint
 *   data, and actions (`acceptAll`, `rejectAll`, `save`, `openDialog`,
 *   `optOut`, `identify`) load the engine and forward to it.
 *
 * @internal
 */

import type {
	AllConsentNames,
	ConsentSnapshot,
	ConsentState,
	ResolvedVendor,
} from '@inth/sdk/engine';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import {
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	earlyTapQueue,
	STATIC_BANNER_ATTR,
	STATIC_BANNER_STATE_KEY,
} from '@inth/sdk/runtime/page-globals';
import { mountToolStubsOnDemand } from '@inth/sdk/runtime/stand-in-kernel';
import { firstPaintGateView, firstPaintViewHas } from '@inth/sdk/session';

import type {
	AstroConsentClient,
	AstroConsentSaveInput,
	AstroEngineClient,
} from '../astro-consent-client.model';
import { hasImmediateScript } from '../banner/immediate-script.model';
import type {
	InthClientOptionsExtension,
	InthResolvedOptions,
} from '../inth-options.model';
import { attachBannerActions } from './attach-banner-actions';
import type { ConsentBoot } from './consent-boot.model';
import { getWindow } from './get-window';
import { GLOBAL_KEY } from './page-state.model';
import { readConsentBoot } from './read-consent-boot';
import { registerDeferredClient } from './register-deferred-client';
import {
	armEarlyTapRetry,
	scheduleDeferredEngine,
	unhideEarlyTap,
} from './schedule-deferred-engine';
import { loadIABFoldingPanel, warmDialog } from './warm-dialog';

/** What the engine hands over to, from the shell. @internal */
export type EngineHandoff = Record<string, never>;

/** What the engine chunk exports. @internal */
export interface EngineModule {
	boot: (
		options: InthResolvedOptions,
		extension: InthClientOptionsExtension,
		handoff: EngineHandoff
	) => AstroEngineClient;
}

const assertRemovedExtensionOptionsAbsent =
	function assertRemovedExtensionOptionsAbsent(
		extension: InthClientOptionsExtension
	): void {
		const raw = extension as Record<string, unknown>;
		if (raw.userConsent !== undefined) {
			throw new Error(
				'@inth/astro: `userConsent` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
			);
		}
		if (raw.prefetch !== undefined) {
			throw new Error(
				'@inth/astro: `prefetch` has been removed. The policies session reads `/v1/consent/init` directly, or use `resolveFirstPaint()` / `firstPaintForRequest()` from "@inth/sdk/session" for server first paint.'
			);
		}
	};

const STATIC_BANNER_OPEN_PAYLOAD = {
	firstLayer: 'choice',
	open: ['purpose:necessary'],
	operations: [
		'purpose:necessary',
		'purpose:functionality',
		'purpose:experience',
		'purpose:analytics',
		'purpose:marketing',
	],
};

const firstPaintSnapshot = function firstPaintSnapshot(
	boot: ConsentBoot
): ConsentSnapshot {
	const fp =
		boot.fp ??
		(boot.sb
			? (STATIC_BANNER_OPEN_PAYLOAD as unknown as ConsentBoot['fp'])
			: null);
	const openSet = new Set(fp?.open);
	const effectivePermissions: ConsentState = {
		analytics: openSet.has('purpose:analytics'),
		experience: openSet.has('purpose:experience'),
		functionality: openSet.has('purpose:functionality'),
		marketing: openSet.has('purpose:marketing'),
		necessary: openSet.has('purpose:necessary') || fp === null,
	};
	const gates = new Map(
		(fp?.operations ?? []).map((key) => [
			key,
			{
				nextChangeAt: fp?.nextChangeAt ?? null,
				open: openSet.has(key),
				reasons: [],
			},
		])
	);
	const firstLayer = fp?.firstLayer ?? 'none';
	return Object.freeze({
		activeUI: firstLayer === 'none' ? 'none' : 'banner',
		contract: 2,
		effectivePermissions: Object.freeze(effectivePermissions),
		evaluatedAt: 0,
		experiment: fp?.experiment ?? null,
		experimentPending: false,
		firstLayer,
		gates,
		model: 'policies',
		nextDeadline: null,
		overrides: {},
		policy: boot.iab ? { adapters: [{ kind: 'iab-tcf', version: '1' }] } : null,
		policyPending: true,
		privacySignals: {
			gpc: { active: fp?.gpc === true, detected: fp?.gpc === true },
		},
		restrictions: {},
		revision: 0,
		session: null,
		signals: { gpc: fp?.gpc === true },
		subject: null,
		user: null,
		vendorChoice: null,
		vendors: null,
		wording: null,
	}) as unknown as ConsentSnapshot;
};

interface StaticBannerSignal {
	s?: 'matched' | 'rejected';
	i?: unknown;
}

type StaticBannerListener = (
	status: 'matched' | 'rejected',
	init?: unknown
) => void;

const resolvedStaticSnapshot = function resolvedStaticSnapshot(
	base: ConsentSnapshot,
	init?: unknown
): ConsentSnapshot {
	const raw = init as
		| {
				branding?: ConsentSnapshot['branding'];
				policy?: ConsentSnapshot['policy'];
				wording?: ConsentSnapshot['wording'];
		  }
		| undefined;
	return Object.freeze({
		...base,
		activeUI: 'banner',
		branding: raw?.branding ?? base.branding,
		explicitChoice: null,
		firstLayer: 'choice',
		policy: raw?.policy ?? base.policy,
		policyPending: false,
		resolution: { status: 'matched' },
		wording: raw?.wording ?? null,
	}) as unknown as ConsentSnapshot;
};

const scheduleStaticBannerEngine = function scheduleStaticBannerEngine(
	start: () => void,
	onPress: (action: string) => void
): () => void {
	const cleanups: (() => void)[] = [];
	let done = false;
	const fire = (): void => {
		if (done) {
			return;
		}
		done = true;
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
		start();
	};
	const listen = (
		target: EventTarget,
		type: string,
		handler: (event: Event) => void,
		capture = true
	): void => {
		target.addEventListener(type, handler, capture);
		cleanups.push(() => target.removeEventListener(type, handler, capture));
	};
	const isConsentSurface = (target: Element | null): boolean =>
		Boolean(
			target?.closest?.(
				`${EARLY_TAP_ROOT},[data-inth-action],[data-inth-surface="trigger"],[data-inth-privacy-choices-link]`
			)
		);
	const onIntent = (event: Event): void => {
		const target = event.target as Element | null;
		if (!isConsentSurface(target)) {
			return;
		}
		const action =
			target?.closest?.('[data-action]')?.getAttribute('data-action') ??
			target?.closest?.('[data-inth-action]')?.getAttribute('data-inth-action');
		if (action) {
			onPress(action);
		}
		fire();
	};
	const onHover = (event: Event): void => {
		const target = event.target as Element | null;
		const button = target?.closest?.(`${EARLY_TAP_ROOT} [data-action]`);
		if (!button) {
			return;
		}
		const action = button.getAttribute('data-action');
		if (action) {
			onPress(action);
		}
		fire();
	};
	listen(document, 'pointerdown', onIntent, true);
	listen(document, 'keydown', onIntent, true);
	listen(document, 'focusin', onIntent, true);
	listen(document, 'click', onIntent, true);
	listen(document, 'pointerover', onHover, true);
	listen(document, 'astro:after-swap', fire, false);
	return () => {
		done = true;
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
	};
};

const canWait = function canWait(
	boot: ConsentBoot,
	extension: InthClientOptionsExtension,
	options: InthResolvedOptions
): boolean {
	const blocker = extension.networkBlocker;
	const isStatic = boot.sb === true;
	const hasReadyBanner = isStatic
		? document.querySelector(`[${STATIC_BANNER_ATTR}]`) !== null
		: boot.fp !== null && boot.fp.firstLayer !== 'none';
	return (
		boot.d &&
		hasReadyBanner &&
		!boot.iab &&
		!document.querySelector('[data-blocking="true"]') &&
		!document.querySelector(`${EARLY_TAP_ROOT}[data-flow="all-in-one"]`) &&
		!extension.consentSource &&
		!extension.session &&
		!(blocker && blocker.enabled !== false) &&
		!hasImmediateScript(options.scripts, boot.fp) &&
		!hasImmediateScript(extension.scripts, boot.fp) &&
		!document.querySelector(
			'script[data-inth-category="necessary"], script[data-inth-purpose="necessary"]'
		) &&
		document.querySelectorAll(EARLY_TAP_ROOT).length === 1 &&
		window.location.hash !== '#inth-preferences'
	);
};

const NO_VENDORS: readonly ResolvedVendor[] = [];

/**
 * Start the page's consent client: the deferred shell reading session
 * first-paint data, or, without boot data, the engine immediately.
 *
 * @internal
 */
export const startDeferredClient = function startDeferredClient(
	options: InthResolvedOptions,
	loadEngine: () => Promise<EngineModule>,
	extension: InthClientOptionsExtension = {}
): AstroConsentClient | null {
	const browserWindow = getWindow();
	if (!browserWindow) {
		throw new Error(
			'@inth/astro: the consent client requires a browser environment.'
		);
	}
	assertRemovedExtensionOptionsAbsent(extension);
	const existing = browserWindow[GLOBAL_KEY];
	if (existing) {
		return existing;
	}
	const importEngine = (): Promise<EngineModule> =>
		importChunk(loadEngine, (module) =>
			typeof module.boot === 'function' ? module : undefined
		);
	attachBannerActions();
	const boot = readConsentBoot();

	let engine: AstroEngineClient | null = null;
	let loading: Promise<AstroEngineClient> | null = null;
	let disarmTapRetry: (() => void) | null = null;
	let disposed = false;
	let stopTrigger = (): void => undefined;
	let stopToolStubs = (): void => undefined;

	if (!boot) {
		void (async () => {
			try {
				const module = await importEngine();
				if (!getWindow()?.[GLOBAL_KEY]) {
					module.boot(options, extension, {});
				}
			} catch (error) {
				console.warn('@inth/astro: the consent engine failed to load.', error);
			}
		})();
		return null;
	}

	let snapshot = firstPaintSnapshot(boot);
	const resolveInitialGateView = () => {
		if (boot.fp) {
			return firstPaintGateView(boot.fp);
		}
		if (boot.sb) {
			return firstPaintGateView(STATIC_BANNER_OPEN_PAYLOAD as never);
		}
		return null;
	};
	const gateView = resolveInitialGateView();
	const replays: ('all' | 'none')[] = [];
	const listeners = new Set<(next: ConsentSnapshot) => void>();
	let resolveReady: () => void = () => undefined;
	// oxlint-disable-next-line promise/avoid-new -- Settles when the engine attaches.
	const ready = new Promise<void>((resolve) => {
		resolveReady = resolve;
	});

	const notify = (): void => {
		const next = engine ? engine.getConsent() : snapshot;
		for (const listener of [...listeners]) {
			listener(next);
		}
	};

	const attach = (real: AstroEngineClient): void => {
		engine = real;
		disarmTapRetry?.();
		real.subscribe(notify);
		for (const choice of replays.splice(0)) {
			void (choice === 'all' ? real.acceptAll() : real.rejectAll());
		}
		resolveReady();
		notify();
	};

	const start = (): Promise<AstroEngineClient> => {
		stopTrigger();
		loading ??= (async () => {
			try {
				const module = await importEngine();
				if (disposed) {
					throw new Error('@inth/astro: the consent client was disposed.');
				}
				const real = module.boot(options, extension, {});
				attach(real);
				return real;
			} catch (error) {
				loading = null;
				throw error;
			}
		})();
		return loading;
	};

	const armTapRetry = (retry: () => void): void => {
		if (disarmTapRetry) {
			return;
		}
		const stopEarlyRetry = armEarlyTapRetry(() => {
			disarmTapRetry?.();
			retry();
		});
		const onClick = (event: Event): void => {
			const button = (event.target as Element | null)?.closest?.(
				`${EARLY_TAP_ROOT} [data-action]`
			);
			if (!button || engine || disposed) {
				return;
			}
			disarmTapRetry?.();
			const action = button.getAttribute('data-action');
			if (action === 'accept') {
				replays.push('all');
			} else if (action === 'reject') {
				replays.push('none');
			}
			retry();
		};
		document.addEventListener('click', onClick, true);
		disarmTapRetry = (): void => {
			stopEarlyRetry();
			document.removeEventListener('click', onClick, true);
			disarmTapRetry = null;
		};
	};

	const request = (): void => {
		void (async () => {
			try {
				await start();
			} catch (error) {
				if (!disposed) {
					unhideEarlyTap();
					armTapRetry(request);
					console.warn(
						'@inth/astro: the consent engine failed to load.',
						error
					);
				}
			}
		})();
	};

	const client: AstroConsentClient = {
		async acceptAll() {
			await (engine ?? (await start())).acceptAll();
		},
		closeDialog() {
			engine?.closeDialog();
		},
		dispose() {
			if (disposed) {
				return;
			}
			disposed = true;
			stopTrigger();
			stopToolStubs();
			disarmTapRetry?.();
			listeners.clear();
			engine?.dispose();
			const current = getWindow();
			if (current?.[GLOBAL_KEY] === client) {
				current[GLOBAL_KEY] = undefined;
			}
		},
		getConsent() {
			return engine ? engine.getConsent() : snapshot;
		},
		getDeclaredVendors() {
			return engine ? engine.getDeclaredVendors() : NO_VENDORS;
		},
		getVendorChoice() {
			return engine ? engine.getVendorChoice() : null;
		},
		has(target) {
			return engine
				? engine.has(target)
				: gateView !== null && firstPaintViewHas(gateView, target);
		},
		async identify(user) {
			await (engine ?? (await start())).identify(user);
		},
		isVendorAllowed(vendorId) {
			return engine
				? engine.isVendorAllowed(vendorId)
				: gateView !== null &&
						firstPaintViewHas(gateView, { service: vendorId });
		},
		async openDialog(kind = 'preferences', tab?: 'purposes' | 'vendors') {
			if (engine) {
				await engine.openDialog(kind, tab);
				return;
			}
			if (disposed) {
				return;
			}
			if (kind === 'iab' || boot.iab) {
				void (async () => {
					try {
						await loadIABFoldingPanel();
					} catch {
						// The open reports its own failure.
					}
				})();
			}
			await (await start()).openDialog(kind, tab);
		},
		async optOut(opener?: HTMLElement | null) {
			if (engine) {
				await engine.optOut(opener);
				return;
			}
			if (disposed) {
				return;
			}
			await (await start()).optOut(opener);
		},
		options,
		ready,
		async rejectAll() {
			await (engine ?? (await start())).rejectAll();
		},
		get runtime(): ConsentRuntime | undefined {
			return engine?.runtime;
		},
		async save(consents: AstroConsentSaveInput) {
			await (engine ?? (await start())).save(consents);
		},
		get session() {
			return engine?.session ?? extension.session ?? null;
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};

	browserWindow[GLOBAL_KEY] = client;
	// Stand-in consent tools while the engine waits: the first tool call
	// starts it, as a visitor's first tap does.
	stopToolStubs = mountToolStubsOnDemand(
		options.webMCP,
		async () => (await start()).runtime.kernel
	);
	registerDeferredClient(client, {
		engine: start,
		warm: () => {
			request();
		},
	});

	const armEarlyTapNotify = (wakeOnQueued: boolean): void => {
		const queue = earlyTapQueue();
		if (!queue?.taps) {
			return;
		}
		queue[EARLY_TAP_NOTIFY_KEY] = request;
		if (wakeOnQueued && queue.taps.length > 0) {
			request();
		}
	};

	const onBannerPress = (action: string): void => {
		if (action === 'customize' || action === 'opt-out') {
			void warmDialog(client);
		}
	};

	const armStaticBanner = (): (() => void) => {
		const host = browserWindow as unknown as Record<string, unknown>;
		const stopStaticListener = (): void => {
			if (typeof host[STATIC_BANNER_STATE_KEY] === 'function') {
				Reflect.deleteProperty(host, STATIC_BANNER_STATE_KEY);
			}
		};
		const stopIntent = scheduleStaticBannerEngine(request, onBannerPress);
		const onStaticSignal: StaticBannerListener = (status, init) => {
			if (disposed || engine) {
				return;
			}
			stopStaticListener();
			if (status === 'matched') {
				snapshot = resolvedStaticSnapshot(snapshot, init);
				notify();
			} else {
				request();
			}
		};
		const existingSignal = host[STATIC_BANNER_STATE_KEY] as
			| StaticBannerSignal
			| StaticBannerListener
			| undefined;
		if (
			existingSignal &&
			typeof existingSignal === 'object' &&
			(existingSignal.s === 'matched' || existingSignal.s === 'rejected')
		) {
			onStaticSignal(existingSignal.s, existingSignal.i);
		} else {
			host[STATIC_BANNER_STATE_KEY] = onStaticSignal;
		}
		return () => {
			stopStaticListener();
			stopIntent();
		};
	};

	const waits = canWait(boot, extension, options);
	if (waits) {
		stopTrigger = boot.sb
			? armStaticBanner()
			: scheduleDeferredEngine(request, onBannerPress);
		armEarlyTapNotify(true);
	} else {
		armEarlyTapNotify(false);
		request();
	}
	return client;
};
export type { AllConsentNames };
