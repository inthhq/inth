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
	HasTarget,
	LegacyCondition,
	ResolvedVendor,
} from '@inth/sdk/engine';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import {
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import type { FirstPaintPayload } from '@inth/sdk/server';

import type {
	AstroConsentClient,
	AstroConsentSaveInput,
	AstroEngineClient,
} from '../astro-consent-client.model';
import type {
	InthClientOptionsExtension,
	InthResolvedOptions,
} from '../inth-options.model';
import type { ConsentDialogKind } from '../ui/register-dialog-adapter';
import { attachBannerActions } from './attach-banner-actions';
import type { ConsentBoot } from './consent-boot.model';
import { getWindow } from './get-window';
import { loadDialog } from './load-dialog';
import { GLOBAL_KEY } from './page-state.model';
import { readConsentBoot } from './read-consent-boot';
import { readPageNonce } from './read-page-nonce';
import { registerDeferredClient } from './register-deferred-client';
import {
	scheduleDeferredEngine,
	unhideEarlyTap,
} from './schedule-deferred-engine';
import { warmDialog } from './warm-dialog';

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

const firstPaintHas = function firstPaintHas(
	fp: FirstPaintPayload | null,
	target: HasTarget | LegacyCondition
): boolean {
	if (!fp) {
		return false;
	}
	const open = new Set(fp.open);
	const evalTarget = (node: HasTarget | LegacyCondition): boolean => {
		if (typeof node === 'string') {
			return open.has(`purpose:${node}`);
		}
		if ('service' in node) {
			if ('operation' in node && node.operation) {
				return open.has(`${node.service}/${node.operation}`);
			}
			return open.has(node.service);
		}
		if ('and' in node && Array.isArray(node.and)) {
			return node.and.every(evalTarget);
		}
		if ('or' in node && Array.isArray(node.or)) {
			return node.or.some(evalTarget);
		}
		if ('not' in node && node.not !== undefined) {
			return !evalTarget(node.not);
		}
		return false;
	};
	return evalTarget(target);
};

const firstPaintSnapshot = function firstPaintSnapshot(
	boot: ConsentBoot
): ConsentSnapshot {
	const { fp } = boot;
	const openSet = new Set(fp?.open);
	const effectivePermissions: ConsentState = {
		experience: openSet.has('purpose:experience'),
		functionality: openSet.has('purpose:functionality'),
		marketing: openSet.has('purpose:marketing'),
		measurement: openSet.has('purpose:measurement'),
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
		model: 'policy-packs',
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

const canWait = function canWait(
	boot: ConsentBoot,
	extension: InthClientOptionsExtension
): boolean {
	const blocker = extension.networkBlocker;
	return (
		boot.d &&
		boot.fp !== null &&
		boot.fp.firstLayer !== 'none' &&
		!boot.iab &&
		!document.querySelector('[data-blocking="true"]') &&
		!document.querySelector(`${EARLY_TAP_ROOT}[data-flow="all-in-one"]`) &&
		!extension.consentSource &&
		!extension.session &&
		!(blocker && blocker.enabled !== false) &&
		(extension.scripts?.length ?? 0) === 0 &&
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

	const nonce = readPageNonce();
	const snapshot = firstPaintSnapshot(boot);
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

	const loadOpenDialog = (kind: ConsentDialogKind): Promise<unknown> =>
		loadDialog(options.ui, kind, nonce);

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
			return engine ? engine.has(target) : firstPaintHas(boot.fp, target);
		},
		async identify(user) {
			await (engine ?? (await start())).identify(user);
		},
		isVendorAllowed(vendorId) {
			return engine
				? engine.isVendorAllowed(vendorId)
				: firstPaintHas(boot.fp, { service: vendorId });
		},
		async openDialog(kind = 'preferences', tab?: 'purposes' | 'vendors') {
			if (engine) {
				await engine.openDialog(kind, tab);
				return;
			}
			if (disposed) {
				return;
			}
			void (async () => {
				try {
					await loadOpenDialog(kind);
				} catch {
					// The open reports its own failure.
				}
			})();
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
	registerDeferredClient(client, {
		engine: start,
		warm: () => {
			request();
		},
	});

	const waits = canWait(boot, extension);
	if (waits) {
		stopTrigger = scheduleDeferredEngine(request, (action) => {
			if (action === 'customize' || action === 'opt-out') {
				void warmDialog(client);
			}
		});
		const queue = earlyTapQueue();
		if (queue?.taps) {
			queue[EARLY_TAP_NOTIFY_KEY] = request;
			if (queue.taps.length > 0) {
				request();
			}
		}
	} else {
		const queue = earlyTapQueue();
		if (queue?.taps) {
			queue[EARLY_TAP_NOTIFY_KEY] = request;
		}
		request();
	}
	return client;
};
export type { AllConsentNames };
