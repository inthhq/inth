/**
 * Thin `window.inth` hosted global for `dist/inth.js` and `dist/inth.hosted.js`.
 *
 * Keeps the initial script-tag download around ~17 KB brotli by handling the
 * standard fresh-visit opt-in choice banner directly from `/v1/consent/init`,
 * while loading `inth.engine.js` (and `inth.session.js` when preferences open)
 * on demand. Every listener, queued call, and prefetched `/v1/consent/init`
 * response hands off seamlessly once `inth.engine.js` attaches.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	AllConsentNames,
	ConsentSnapshot,
	HasCondition,
	HasTarget,
	KernelActiveUI,
	KernelHosting,
	KernelUser,
	OptOutResult,
	ResolvedVendor,
	SaveResult,
	Unsubscribe,
} from '@inth/sdk-core';
import { identifyInit, sameChoicePurposes } from '@inth/sdk-core/session';

import type {
	ConsentClient,
	ConsentClientEventMap,
	ConsentSaveInput,
	ConsentUIHandle,
	ConsentUIOptions,
	ScriptTagClientOptions,
} from '../consent-client.model';
import { createDeferred } from '../create-deferred';
import type { GlobalApiBase, QueuedCall } from '../create-global-with';
import type { HostedGlobalApi } from '../create-hosted-global';
import { dropRejection } from '../drop-rejection';
import { GLOBAL_NAME } from '../global-name';
import {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
	PRIVACY_CHOICES_ATTRIBUTE,
} from '../page-actions.model';
import {
	MANUAL_ATTRIBUTE,
	mergeClientOptions,
	readScriptOptions,
} from '../script-tag-options.model';
import { createSessionFileLoader } from '../ui/load-session-file';
import { version } from '../version';
import {
	loadContainerFile,
	loadEngineFile,
	preloadSessionFile,
	readPublishedContainer,
} from './load-engine-file';
import type { ThinContainerAsset } from './load-engine-file';
import { mountThinBanner, resolveThinContainerType } from './thin-banner';
import type { ThinBannerHandle } from './thin-banner';
import {
	buildThinSnapshot,
	canUseThinBoot,
	canUseThinInit,
	clearThinPendingTap,
	createThinPendingSnapshot,
	hasStoredConsentState,
	readExistingPrefetchedInit,
	readThinPendingTap,
	readThinReturningState,
	resolveThinProjectUrl,
	storePrefetchedInit,
	thinChoicePurposes,
	thinHas,
	writeThinPendingTap,
} from './thin-init.model';
import type { ThinInitPayload, ThinPendingTap } from './thin-init.model';
import {
	activateThinGatedScripts,
	hasImmediateScriptsOrIframes,
	startThinConfigScripts,
	watchGatedIframes,
} from './thin-scripts';

type GlobalWindow = Window & {
	[GLOBAL_NAME]?: GlobalApiBase | QueuedCall[] | unknown;
};

type EventName = keyof ConsentClientEventMap;

const NO_VENDORS: readonly ResolvedVendor[] = [];
const INIT_TIMEOUT_MS = 10_000;

const PAGE_ACTION_METHODS: Record<string, string> = {
	banner: 'showBanner',
	dismiss: 'dismissNotice',
	'opt-out': 'optOut',
};

const dispatchDocumentEvent = (name: EventName, detail: unknown): void => {
	if (typeof document !== 'undefined') {
		document.dispatchEvent(new CustomEvent(`inth:${name}`, { detail }));
	}
};

const createThinHostedFactory = (options?: { projectUrl?: string }) => {
	const factory = () => {
		throw new Error(
			'@inth/sdk/hosted: hosted() transport factory requires the full engine.'
		);
	};
	return Object.assign(factory, {
		kind: 'hosted' as const,
		projectUrl: options?.projectUrl,
		type: 'hosted' as const,
	});
};

const fetchThinInit = async (
	projectUrl: string,
	language: string | null
): Promise<ThinInitPayload> => {
	const params = new URLSearchParams({ age: 'unknown' });
	if (language) {
		params.set('lang', language);
	}
	const { url, headers } = identifyInit(
		`${projectUrl}/v1/consent/init?${params.toString()}`,
		'@inth/browser'
	);
	const controller =
		typeof AbortController === 'undefined' ? null : new AbortController();
	const timer = setTimeout(() => controller?.abort(), INIT_TIMEOUT_MS);
	try {
		const res = await fetch(url, {
			credentials: 'same-origin',
			headers,
			method: 'GET',
			signal: controller?.signal,
		});
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
		return (await res.json()) as ThinInitPayload;
	} finally {
		clearTimeout(timer);
	}
};

// The kernel reads stored taps as init completes. A later tap or a failed
// storage write needs the same policy and purpose checks before saving.
const replayUnstoredTap = async (
	client: ConsentClient,
	tap: ThinPendingTap
): Promise<void> => {
	await client.ready();
	const { session } = client.getSnapshot();
	if (
		session?.status === 'ready' &&
		session.policy === tap.policy &&
		session.firstLayer === 'choice' &&
		(!tap.choicePurposes ||
			sameChoicePurposes(tap.choicePurposes, session.choicePurposes))
	) {
		await client.kernel.commands.save(
			tap.action === 'accept' ? 'all' : 'none',
			{
				actionAt: tap.at,
				uiSource: 'banner',
			}
		);
	}
};

interface UpgradeIntent {
	readonly openSettings?: boolean;
	readonly replayTap?: { tap: ThinPendingTap; stored: boolean };
}

/**
 * Create the thin hosted global API installed by `inth.js` / `inth.hosted.js`.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One self-contained boot shell and engine handoff.
export const createThinHostedGlobal = function createThinHostedGlobal(
	own: HTMLScriptElement | null
): HostedGlobalApi {
	const explicitMode = own?.getAttribute('data-mode');
	if (
		explicitMode !== undefined &&
		explicitMode !== null &&
		explicitMode !== 'hosted'
	) {
		throw new Error(
			"@inth/sdk/hosted: data-mode must be 'hosted' when using this bundle."
		);
	}

	const scriptOptions = readScriptOptions(own);
	const queuedConfigs: ScriptTagClientOptions[] = [];
	const subscribers = new Set<(snapshot: ConsentSnapshot) => void>();
	const subscriberCleanups = new Map<
		(snapshot: ConsentSnapshot) => void,
		Unsubscribe
	>();
	const eventListeners: {
		[K in EventName]: Set<(payload: ConsentClientEventMap[K]) => void>;
	} = {
		choicesChanged: new Set(),
		consent: new Set(),
		error: new Set(),
		ready: new Set(),
		surfaceShown: new Set(),
		ui: new Set(),
		uiChanged: new Set(),
	};
	const eventCleanups = new Map<unknown, Unsubscribe>();
	const initListeners = new Set<(client: ConsentClient) => void>();
	const bufferedAgent: Parameters<GlobalApiBase['provideAgent']>[0][] = [];
	const bufferedGPP: Parameters<GlobalApiBase['provideGPP']>[0][] = [];
	let queuedActions: QueuedCall[] = [];

	let initialized = false;
	let disposed = false;
	let resolvedOptions: ScriptTagClientOptions = scriptOptions;
	let snapshot: ConsentSnapshot = createThinPendingSnapshot(
		scriptOptions.consentCategories
	);
	let revision = 0;
	let readySettled = false;
	let lastNotifiedSnapshot: ConsentSnapshot | null = null;
	let lastActiveUI: KernelActiveUI = 'none';
	let latestInit: ThinInitPayload | null = null;
	let initStarted = false;
	let banner: ThinBannerHandle | null = null;
	let stopIframeWatch: (() => void) | null = null;
	let stopPageClick: (() => void) | null = null;
	let stopDomReady: (() => void) | null = null;
	let stopStorageWatch: (() => void) | null = null;

	let realApi: HostedGlobalApi | null = null;
	let upgradePromise: Promise<HostedGlobalApi> | null = null;
	let pendingReplayTap: UpgradeIntent['replayTap'];
	let pendingOpenSettings = false;

	const readyDeferred = createDeferred<ConsentSnapshot>();

	const emitEvent = <K extends EventName>(
		name: K,
		payload: ConsentClientEventMap[K]
	): void => {
		for (const listener of [...eventListeners[name]]) {
			try {
				listener(payload);
			} catch (error) {
				// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
				console.error(
					`@inth/sdk: a "${name}" listener threw; the other listeners still run.`,
					error
				);
			}
		}
		dispatchDocumentEvent(name, payload);
	};

	const notifySubscribers = (next: ConsentSnapshot): void => {
		if (next === lastNotifiedSnapshot) {
			return;
		}
		lastNotifiedSnapshot = next;
		for (const listener of [...subscribers]) {
			try {
				listener(next);
			} catch (error) {
				// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
				console.error('@inth/sdk: a subscribe() listener threw.', error);
			}
		}
	};

	const settleReady = (next: ConsentSnapshot): void => {
		if (readySettled || disposed) {
			return;
		}
		readySettled = true;
		readyDeferred.resolve(next);
		emitEvent('ready', next);
	};

	const updateSnapshot = (
		next: ConsentSnapshot,
		options?: { readonly choiceChanged?: boolean }
	): void => {
		snapshot = next;
		notifySubscribers(next);
		if (options?.choiceChanged) {
			emitEvent('choicesChanged', next);
			emitEvent('consent', next);
		}
		if (next.activeUI !== lastActiveUI) {
			lastActiveUI = next.activeUI;
			emitEvent('uiChanged', next.activeUI);
			emitEvent('ui', next.activeUI);
		}
	};

	const destroyThinUI = (): void => {
		stopDomReady?.();
		stopDomReady = null;
		banner?.destroy();
		banner = null;
	};

	const cleanupThinListeners = (): void => {
		stopIframeWatch?.();
		stopIframeWatch = null;
		stopPageClick?.();
		stopPageClick = null;
		stopStorageWatch?.();
		stopStorageWatch = null;
	};

	const startPrefetchedInit = (
		opts: ScriptTagClientOptions
	): Promise<ThinInitPayload> | null => {
		if (initStarted) {
			return null;
		}
		const projectUrl = resolveThinProjectUrl(opts);
		if (!projectUrl || opts.enabled === false) {
			return null;
		}
		if (
			opts.overrides?.country !== undefined ||
			opts.overrides?.region !== undefined ||
			opts.overrides?.gpc !== undefined
		) {
			return null;
		}
		initStarted = true;
		const language = opts.overrides?.language ?? null;
		const existing = readExistingPrefetchedInit(projectUrl, language);
		if (existing) {
			return existing;
		}
		const promise = fetchThinInit(projectUrl, language);
		storePrefetchedInit(projectUrl, language, promise);
		return promise;
	};

	const preloadEngine = (): void => {
		if (realApi || upgradePromise || disposed) {
			return;
		}
		const run = async (): Promise<void> => {
			try {
				await loadEngineFile(own, resolvedOptions.nonce);
			} catch {
				// Preload is best-effort; explicit interaction retries cleanly.
			}
		};
		void run();
	};

	const attachRealSubscriber = (
		created: HostedGlobalApi,
		listener: (next: ConsentSnapshot) => void
	): void => {
		const off = created.subscribe((next) => {
			snapshot = next;
			lastActiveUI = next.activeUI;
			if (next !== lastNotifiedSnapshot) {
				lastNotifiedSnapshot = next;
				listener(next);
			}
		});
		subscriberCleanups.set(listener, off);
	};

	const clearThinBannerAfterReady = async (
		created: HostedGlobalApi,
		offSwap: Unsubscribe
	): Promise<void> => {
		try {
			const snap = await created.ready();
			if (snap.activeUI === 'none') {
				destroyThinUI();
				offSwap();
			}
		} catch {
			offSwap();
		}
	};

	const runUpgrade = async (): Promise<HostedGlobalApi> => {
		const { nonce } = resolvedOptions;
		const engine = await loadEngineFile(own, nonce);
		if (disposed) {
			throw new Error('@inth/sdk: client was disposed before engine loaded.');
		}
		const created = engine.createHostedGlobal({
			deferSessionUI: () => pendingReplayTap !== undefined,
			loadSessionUI: createSessionFileLoader(own),
			pkg: '@inth/sdk',
		});
		for (const agentMod of bufferedAgent.splice(0)) {
			created.provideAgent(agentMod);
		}
		for (const gppMod of bufferedGPP.splice(0)) {
			created.provideGPP(gppMod);
		}
		cleanupThinListeners();
		const realClient = created.init(resolvedOptions);
		realApi = created;

		for (const listener of [...subscribers]) {
			attachRealSubscriber(created, listener);
		}
		for (const [name, set] of Object.entries(eventListeners) as [
			EventName,
			Set<(payload: unknown) => void>,
		][]) {
			for (const listener of [...set]) {
				if (name === 'ready' && readySettled) {
					continue;
				}
				const off = created.on(name, listener as never);
				eventCleanups.set(listener, off);
			}
		}

		if (pendingReplayTap) {
			const { tap, stored } = pendingReplayTap;
			try {
				if (stored) {
					await created.ready();
				} else {
					await replayUnstoredTap(realClient, tap);
				}
			} finally {
				// Recheck the settled choice before starting any UI download.
				pendingReplayTap = undefined;
				realClient.ui?.update();
			}
			destroyThinUI();
		}
		if (banner) {
			const offSwap = created.on('uiChanged', (nextUI) => {
				if (nextUI !== 'none') {
					destroyThinUI();
					offSwap();
				}
			});
			if (!pendingOpenSettings) {
				void clearThinBannerAfterReady(created, offSwap);
			}
		}
		const finalSnap = await created.ready();
		if (pendingOpenSettings && !disposed) {
			pendingOpenSettings = false;
			created.openDialog();
		}
		snapshot = finalSnap;
		settleReady(finalSnap);

		for (const listener of [...initListeners]) {
			initListeners.delete(listener);
			listener(realClient);
		}

		while (queuedActions.length > 0) {
			const [method, ...args] = queuedActions.shift() as QueuedCall;
			const fn = (created as unknown as Record<string, unknown>)[method];
			if (typeof fn === 'function') {
				try {
					// oxlint-disable-next-line no-await-in-loop -- Queue order is the contract.
					await (fn as (...params: unknown[]) => unknown).apply(created, args);
				} catch (error) {
					// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
					console.error(
						`@inth/sdk: queued inth.${method}() failed; continuing with the rest of the queue.`,
						error
					);
				}
			}
		}
		return created;
	};

	const upgradeToEngine = (
		intent: UpgradeIntent = {}
	): Promise<HostedGlobalApi> => {
		if (intent.replayTap) {
			pendingReplayTap = intent.replayTap;
		}
		if (intent.openSettings) {
			pendingOpenSettings = true;
			preloadSessionFile(own);
		}
		if (realApi) {
			if (intent.openSettings) {
				realApi.openDialog();
			}
			return Promise.resolve(realApi);
		}
		if (upgradePromise) {
			return upgradePromise;
		}
		const run = async (): Promise<HostedGlobalApi> => {
			try {
				return await runUpgrade();
			} catch (error) {
				upgradePromise = null;
				if (!readySettled) {
					readyDeferred.reject(error);
				} else if (!realApi && !disposed) {
					emitEvent('error', error);
				}
				throw error;
			}
		};
		upgradePromise = run();
		return upgradePromise;
	};

	const commitOptimisticChoice = (action: 'accept' | 'reject'): void => {
		if (disposed || !latestInit) {
			return;
		}
		const at = Date.now();
		const tap: ThinPendingTap = {
			action,
			at,
			choicePurposes: thinChoicePurposes(resolvedOptions.consentCategories),
			policy: latestInit.policy?.hash ?? '',
		};
		destroyThinUI();
		if (realApi?.client) {
			// Customize started the engine. Only a pending session still reads
			// stored taps. It can recover this choice even across a fast reload.
			const status = realApi.client.getSnapshot().session?.status ?? 'pending';
			if (status !== 'pending' || !writeThinPendingTap(tap)) {
				dropRejection(replayUnstoredTap(realApi.client, tap));
			}
			return;
		}
		const stored = writeThinPendingTap(tap);
		revision += 1;
		const next = buildThinSnapshot({
			choice: { action, at },
			consentCategories: resolvedOptions.consentCategories,
			init: latestInit,
			revision,
		});
		startThinConfigScripts(
			resolvedOptions.scripts,
			next,
			resolvedOptions.nonce
		);
		activateThinGatedScripts(next, resolvedOptions.nonce);
		updateSnapshot(next, { choiceChanged: true });
		dropRejection(upgradeToEngine({ replayTap: { stored, tap } }));
	};

	const mountBannerWhenBodyReady = (
		initPayload: ThinInitPayload,
		containerAsset: ThinContainerAsset
	): void => {
		const mount = (): void => {
			if (disposed || banner || realApi) {
				return;
			}
			banner = mountThinBanner({
				container: containerAsset,
				init: initPayload,
				legalLinks: resolvedOptions.legalLinks,
				nonce: resolvedOptions.nonce,
				onAccept: () => commitOptimisticChoice('accept'),
				onClose: () => {
					queuedActions.push(['dismissNotice']);
					void upgradeToEngine();
				},
				onCustomize: () => {
					dropRejection(upgradeToEngine({ openSettings: true }));
				},
				onPreloadEngine: preloadEngine,
				onPreloadPanel: () => {
					preloadEngine();
					preloadSessionFile(own);
				},
				onReject: () => commitOptimisticChoice('reject'),
				ui: resolvedOptions.ui === false ? undefined : resolvedOptions.ui,
			});
		};
		if (document.body) {
			mount();
			return;
		}
		document.addEventListener('DOMContentLoaded', mount, { once: true });
		stopDomReady = () =>
			document.removeEventListener('DOMContentLoaded', mount);
	};

	const mountBannerWithContainer = async (
		initPayload: ThinInitPayload
	): Promise<void> => {
		const type = resolveThinContainerType(initPayload);
		const preloaded = readPublishedContainer(type);
		if (preloaded) {
			mountBannerWhenBodyReady(initPayload, preloaded);
			return;
		}
		const loaded = await loadContainerFile(type, own, resolvedOptions.nonce);
		if (disposed || realApi) {
			return;
		}
		if (!loaded) {
			void upgradeToEngine();
			return;
		}
		mountBannerWhenBodyReady(initPayload, loaded);
	};

	const handlePrefetchedInit = async (
		prefetched: Promise<ThinInitPayload>,
		restoredTap: ThinPendingTap | undefined
	): Promise<void> => {
		let initPayload: ThinInitPayload;
		try {
			initPayload = await prefetched;
		} catch {
			if (!(disposed || realApi)) {
				void upgradeToEngine();
			}
			return;
		}
		if (disposed || realApi) {
			return;
		}
		if (!canUseThinInit(initPayload, resolvedOptions)) {
			void upgradeToEngine();
			return;
		}
		latestInit = initPayload;
		if (
			restoredTap &&
			restoredTap.policy === (initPayload.policy?.hash ?? '') &&
			(!restoredTap.choicePurposes ||
				sameChoicePurposes(
					restoredTap.choicePurposes,
					thinChoicePurposes(resolvedOptions.consentCategories)
				))
		) {
			revision += 1;
			const restored = buildThinSnapshot({
				choice: { action: restoredTap.action, at: restoredTap.at },
				consentCategories: resolvedOptions.consentCategories,
				init: initPayload,
				revision,
			});
			startThinConfigScripts(
				resolvedOptions.scripts,
				restored,
				resolvedOptions.nonce
			);
			activateThinGatedScripts(restored, resolvedOptions.nonce);
			updateSnapshot(restored);
			settleReady(restored);
			dropRejection(
				upgradeToEngine({ replayTap: { stored: true, tap: restoredTap } })
			);
			return;
		}
		if (restoredTap) {
			clearThinPendingTap();
		}
		revision += 1;
		const matched = buildThinSnapshot({
			consentCategories: resolvedOptions.consentCategories,
			init: initPayload,
			revision,
		});
		updateSnapshot(matched);
		settleReady(matched);
		void mountBannerWithContainer(initPayload);
		const checkDeclarativePrivacyLinks = (): void => {
			if (
				!(disposed || realApi) &&
				document.querySelector(`[${PRIVACY_CHOICES_ATTRIBUTE}]`)
			) {
				void upgradeToEngine();
			}
		};
		if (document.readyState === 'loading') {
			document.addEventListener(
				'DOMContentLoaded',
				checkDeclarativePrivacyLinks,
				{ once: true }
			);
		} else {
			checkDeclarativePrivacyLinks();
		}
	};

	const acceptAll = async (): Promise<SaveResult> => {
		if (realApi) {
			return realApi.acceptAll();
		}
		if (latestInit) {
			commitOptimisticChoice('accept');
			return { ok: true };
		}
		const engineApi = await upgradeToEngine();
		return engineApi.acceptAll();
	};

	const rejectAll = async (): Promise<SaveResult> => {
		if (realApi) {
			return realApi.rejectAll();
		}
		if (latestInit) {
			commitOptimisticChoice('reject');
			return { ok: true };
		}
		const engineApi = await upgradeToEngine();
		return engineApi.rejectAll();
	};

	const openDialog = (): void => {
		if (realApi) {
			realApi.openDialog();
			return;
		}
		dropRejection(upgradeToEngine({ openSettings: true }));
	};

	const attachThinPageActions = (): void => {
		if (typeof document === 'undefined' || stopPageClick) {
			return;
		}
		const onClick = (event: MouseEvent): void => {
			const { target } = event;
			if (!(target instanceof Element)) {
				return;
			}
			if (target.closest(`[${PRIVACY_CHOICES_ATTRIBUTE}]`)) {
				event.preventDefault();
				openDialog();
				return;
			}
			const actionEl = target.closest(`[${ACTION_ATTRIBUTE}]`);
			const action = actionEl?.getAttribute(ACTION_ATTRIBUTE);
			const link = action ? null : target.closest('a[href]');
			const resolvedAction =
				action ??
				(link?.getAttribute('href')?.endsWith(PREFERENCES_HASH)
					? 'customize'
					: null);
			if (!resolvedAction) {
				return;
			}
			event.preventDefault();
			if (resolvedAction === 'accept') {
				if (latestInit && !realApi) {
					commitOptimisticChoice('accept');
				} else {
					void acceptAll();
				}
			} else if (resolvedAction === 'reject') {
				if (latestInit && !realApi) {
					commitOptimisticChoice('reject');
				} else {
					void rejectAll();
				}
			} else if (resolvedAction === 'customize') {
				openDialog();
			} else {
				queuedActions.push([
					PAGE_ACTION_METHODS[resolvedAction] ?? 'closeConsentUI',
				]);
				void upgradeToEngine();
			}
		};
		document.addEventListener('click', onClick);
		stopPageClick = () => document.removeEventListener('click', onClick);
	};

	const api: HostedGlobalApi = {
		acceptAll,
		get client() {
			return realApi?.client ?? null;
		},
		closeConsentUI: () => {
			pendingOpenSettings = false;
			queuedActions = queuedActions.filter(
				([method]) => method !== 'openDialog'
			);
			if (realApi) {
				realApi.closeConsentUI();
				return;
			}
			destroyThinUI();
		},
		closeDialog: () => {
			api.closeConsentUI();
		},
		config(options) {
			if (realApi) {
				realApi.config(options);
				return;
			}
			if (initialized) {
				return;
			}
			queuedConfigs.push(options);
		},
		devtools: null,
		dismissNotice: async () => {
			const engineApi = await upgradeToEngine();
			return engineApi.dismissNotice();
		},
		dispose: () => {
			if (disposed) {
				return;
			}
			disposed = true;
			destroyThinUI();
			cleanupThinListeners();
			for (const off of subscriberCleanups.values()) {
				off();
			}
			subscriberCleanups.clear();
			subscribers.clear();
			for (const off of eventCleanups.values()) {
				off();
			}
			eventCleanups.clear();
			for (const set of Object.values(eventListeners)) {
				set.clear();
			}
			initListeners.clear();
			realApi?.dispose();
			realApi = null;
		},
		getDeclaredVendors: () =>
			realApi ? realApi.getDeclaredVendors() : NO_VENDORS,
		getOptOutState: () =>
			realApi
				? realApi.getOptOutState()
				: ({
						exercised: [],
						heldBy: 'none',
						optedOut: false,
						rights: [],
					} as unknown as ReturnType<GlobalApiBase['getOptOutState']>),
		getSnapshot: () => (realApi ? realApi.getSnapshot() : snapshot),
		getVendorChoice: () => (realApi ? realApi.getVendorChoice() : null),
		has: (condition: HasTarget | HasCondition<AllConsentNames>) =>
			realApi ? realApi.has(condition) : thinHas(snapshot, condition),
		hasConsented: () => api.hasDecided(),
		hasDecided: () =>
			realApi ? realApi.hasDecided() : snapshot.explicitChoice !== null,
		hosted: createThinHostedFactory as HostedGlobalApi['hosted'],
		get hosting(): KernelHosting | null {
			return realApi ? realApi.hosting : null;
		},
		identify: async (user?: KernelUser | null) => {
			const engineApi = await upgradeToEngine();
			return engineApi.identify(user);
		},
		init(options) {
			if (realApi) {
				return realApi.init(options);
			}
			if (initialized) {
				return null as unknown as ConsentClient;
			}
			initialized = true;
			const configs = options ? [...queuedConfigs, options] : queuedConfigs;
			resolvedOptions = configs.reduce(mergeClientOptions, scriptOptions);
			snapshot = createThinPendingSnapshot(resolvedOptions.consentCategories);

			const thinEligible =
				canUseThinBoot(resolvedOptions) &&
				!hasImmediateScriptsOrIframes(
					resolvedOptions.scripts,
					resolvedOptions.iframeBlocker
				) &&
				queuedActions.length === 0 &&
				(typeof window === 'undefined' ||
					window.location.hash !== PREFERENCES_HASH);

			const projectUrl = resolveThinProjectUrl(resolvedOptions);
			const returning =
				thinEligible && projectUrl
					? readThinReturningState(projectUrl, resolvedOptions)
					: null;
			if (returning) {
				latestInit = returning.init;
				revision += 1;
				const restored = buildThinSnapshot({
					consentCategories: resolvedOptions.consentCategories,
					decisions: {
						at: returning.decisionAt,
						permissions: returning.permissions,
					},
					init: returning.init,
					revision,
				});
				startThinConfigScripts(
					resolvedOptions.scripts,
					restored,
					resolvedOptions.nonce
				);
				activateThinGatedScripts(restored, resolvedOptions.nonce);
				updateSnapshot(restored);
				settleReady(restored);
				attachThinPageActions();
				stopIframeWatch = watchGatedIframes(
					resolvedOptions.iframeBlocker,
					() => {
						void upgradeToEngine();
					}
				);
				if (typeof window !== 'undefined') {
					const onStorage = (event: StorageEvent): void => {
						if (event.key === null || event.key === 'inth') {
							void upgradeToEngine();
						}
					};
					window.addEventListener('storage', onStorage);
					stopStorageWatch = () =>
						window.removeEventListener('storage', onStorage);
				}
				if (returning.hasUnsentOutbox) {
					void upgradeToEngine();
				} else if (
					returning.needsIdleRefresh &&
					typeof window !== 'undefined'
				) {
					const idle = (
						window as Window & {
							requestIdleCallback?: (
								cb: () => void,
								opts?: { timeout: number }
							) => void;
						}
					).requestIdleCallback;
					if (idle) {
						idle(
							() => {
								if (!(disposed || realApi)) {
									void upgradeToEngine();
								}
							},
							{ timeout: 5000 }
						);
					}
				}
				return null as unknown as ConsentClient;
			}

			const prefetched = startPrefetchedInit(resolvedOptions);
			const needsImmediateEngine = !thinEligible || hasStoredConsentState();

			if (needsImmediateEngine || !prefetched) {
				void upgradeToEngine();
				return null as unknown as ConsentClient;
			}

			attachThinPageActions();
			stopIframeWatch = watchGatedIframes(resolvedOptions.iframeBlocker, () => {
				void upgradeToEngine();
			});

			void handlePrefetchedInit(prefetched, readThinPendingTap());
			return null as unknown as ConsentClient;
		},
		isVendorAllowed: (vendorId) =>
			realApi
				? realApi.isVendorAllowed(vendorId)
				: thinHas(snapshot, { service: vendorId }),
		get mode() {
			if (realApi) {
				return realApi.mode;
			}
			return initialized ? 'hosted' : null;
		},
		mountUI: (uiOptions?: ConsentUIOptions): ConsentUIHandle => {
			if (realApi) {
				return realApi.mountUI(uiOptions);
			}
			void upgradeToEngine({ openSettings: false });
			return {
				destroy: () => destroyThinUI(),
				get host() {
					return banner?.host ?? document.createElement('div');
				},
				get root() {
					const host = banner?.host;
					return host
						? (host.shadowRoot ?? host)
						: document.createElement('div');
				},
				update: () => undefined,
			};
		},
		on(event, listener) {
			if (realApi) {
				return realApi.on(event, listener);
			}
			const set = eventListeners[event] as Set<typeof listener>;
			set.add(listener);
			if (event === 'ready' && readySettled) {
				(listener as (payload: ConsentSnapshot) => void)(snapshot);
			}
			if (event === 'ui' && readySettled) {
				(listener as (payload: KernelActiveUI) => void)(snapshot.activeUI);
			}
			return () => {
				set.delete(listener);
				eventCleanups.get(listener)?.();
				eventCleanups.delete(listener);
			};
		},
		onInit(listener) {
			if (realApi) {
				return realApi.onInit(listener);
			}
			initListeners.add(listener);
			return () => {
				initListeners.delete(listener);
			};
		},
		openDialog,
		optOut: async (): Promise<OptOutResult> => {
			const engineApi = await upgradeToEngine();
			return engineApi.optOut();
		},
		pkg: '@inth/sdk',
		policies: (() => {
			throw new Error(
				'@inth/sdk/hosted: policies() requires the full engine; pass contract: "policies" on a script tag.'
			);
		}) as unknown as HostedGlobalApi['policies'],
		processIframes: () => {
			if (realApi) {
				realApi.processIframes();
				return;
			}
			void upgradeToEngine();
		},
		provideAgent(module) {
			if (realApi) {
				realApi.provideAgent(module);
				return;
			}
			bufferedAgent.push(module);
		},
		provideGPP(module) {
			if (realApi) {
				realApi.provideGPP(module);
				return;
			}
			bufferedGPP.push(module);
		},
		push(...calls) {
			if (realApi) {
				return realApi.push(...calls);
			}
			const setupHandlers: Record<string, (...args: unknown[]) => void> = {
				config: (opt) => {
					if (opt && typeof opt === 'object') {
						api.config(opt as ScriptTagClientOptions);
					}
				},
				init: (opt) => {
					api.init(opt as ScriptTagClientOptions | undefined);
				},
				on: (event, listener) => {
					if (typeof event === 'string' && typeof listener === 'function') {
						api.on(event as EventName, listener as never);
					}
				},
				onInit: (listener) => {
					if (typeof listener === 'function') {
						api.onInit(listener as (client: ConsentClient) => void);
					}
				},
				provideAgent: (mod) => {
					if (mod) {
						api.provideAgent(
							mod as Parameters<GlobalApiBase['provideAgent']>[0]
						);
					}
				},
				provideGPP: (mod) => {
					if (mod) {
						api.provideGPP(mod as Parameters<GlobalApiBase['provideGPP']>[0]);
					}
				},
				subscribe: (listener) => {
					if (typeof listener === 'function') {
						api.subscribe(listener as (s: ConsentSnapshot) => void);
					}
				},
			};
			for (const call of calls) {
				const method = Array.isArray(call) ? call[0] : undefined;
				if (typeof method !== 'string') {
					continue;
				}
				const handler = setupHandlers[method];
				if (handler) {
					handler(...(call as QueuedCall).slice(1));
				} else {
					queuedActions.push(call as QueuedCall);
					if (initialized) {
						if (method === 'openDialog') {
							preloadSessionFile(own);
						}
						dropRejection(upgradeToEngine());
					}
				}
			}
			return calls.length;
		},
		ready: () => (realApi ? realApi.ready() : readyDeferred.promise),
		rejectAll,
		save: async (consents: ConsentSaveInput): Promise<SaveResult> => {
			const engineApi = await upgradeToEngine();
			return engineApi.save(consents);
		},
		saveIAB: async (): Promise<SaveResult> => {
			const engineApi = await upgradeToEngine();
			return engineApi.saveIAB();
		},
		setLanguage: (code: string) => {
			if (realApi) {
				realApi.setLanguage(code);
				return;
			}
			queuedActions.push(['setLanguage', code]);
			void upgradeToEngine();
		},
		showBanner: () => {
			if (realApi) {
				realApi.showBanner();
				return;
			}
			if (banner) {
				return;
			}
			queuedActions.push(['showBanner']);
			void upgradeToEngine();
		},
		subscribe(listener) {
			if (realApi) {
				return realApi.subscribe(listener);
			}
			subscribers.add(listener);
			if (readySettled) {
				listener(snapshot);
			}
			return () => {
				subscribers.delete(listener);
				subscriberCleanups.get(listener)?.();
				subscriberCleanups.delete(listener);
			};
		},
		version,
	};

	return api;
};

/**
 * Install the thin hosted API on `window.inth` and replay any queued calls.
 *
 * @internal
 */
export const installThinHostedGlobal = function installThinHostedGlobal(
	own: HTMLScriptElement | null
): HostedGlobalApi {
	const api = createThinHostedGlobal(own);
	if (typeof window === 'undefined') {
		return api;
	}
	const target = window as GlobalWindow;
	const existing = target[GLOBAL_NAME];
	if (
		existing !== null &&
		typeof existing === 'object' &&
		'init' in existing &&
		typeof existing.init === 'function' &&
		'client' in existing
	) {
		return existing as HostedGlobalApi;
	}
	target[GLOBAL_NAME] = api;
	if (Array.isArray(existing)) {
		api.push(...existing);
	}
	const manual =
		own !== null &&
		own.getAttribute(MANUAL_ATTRIBUTE) !== null &&
		own.getAttribute(MANUAL_ATTRIBUTE) !== 'false';
	if (!manual) {
		api.init();
	}
	return api;
};
