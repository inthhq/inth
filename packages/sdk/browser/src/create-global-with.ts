import type {
	ConsentSnapshot,
	KernelHosting,
	KernelUser,
	Unsubscribe,
} from '@inth/sdk-core';
import type {
	ConsentRuntimeGPPFactory,
	ConsentRuntimeModules,
} from '@inth/sdk-core/runtime';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { DevToolsInstance } from '@inth/sdk-dev-tools';

import type {
	ConsentClient,
	ConsentClientEventMap,
	ConsentUIHandle,
	ConsentUIOptions,
	ScriptTagClientOptions,
} from './consent-client.model';
import type { PublishDevToolsLauncher } from './create-browser-dev-tools';
import type { CreateConsentClientContext } from './create-consent-client-with';
import { createDeferred } from './create-deferred';
import { GLOBAL_NAME } from './global-name';
import { appendPartScript } from './init/part-file';
import { partIntegrity } from './init/part-integrity';
import { partSrc } from './init/part-src';
import {
	mergeClientOptions,
	readPageOptions,
	readScriptOptions,
} from './script-tag-options.model';
import { version } from './version';

/**
 * Whether the browser offers WebMCP, so the consent tools can be used. Only
 * then does the tag load `inth.agent.js`.
 */
const browserOffersWebMCP = function browserOffersWebMCP(): boolean {
	const offers = (host: unknown) =>
		typeof (host as { modelContext?: { registerTool?: unknown } } | undefined)
			?.modelContext?.registerTool === 'function';
	return offers(globalThis.document) || offers(globalThis.navigator);
};

/** A call queued before the script loaded: `[method, ...args]`. */
export type QueuedCall = [method: string, ...args: unknown[]];

/**
 * `window.inth`, the one global the script-tag builds use.
 */
export interface GlobalApiBase {
	readonly version: string;
	readonly pkg: string;
	readonly mode: string | null;
	readonly hosting: KernelHosting | null;
	readonly client: ConsentClient | null;
	config: (options: ScriptTagClientOptions) => void;
	init: (options?: ScriptTagClientOptions) => ConsentClient;
	onInit: (listener: (client: ConsentClient) => void) => Unsubscribe;
	/**
	 * Supply the consent tools for agents. `inth.agent.js` calls this,
	 * before or after `init()`; a client with `agent` set mounts them once
	 * they arrive.
	 *
	 * @internal
	 */
	provideAgent: (module: {
		mountConsentAgent: NonNullable<ConsentRuntimeModules['mountAgent']>;
	}) => void;
	/** @internal */
	provideGPP: (module: {
		createGPP: ConsentRuntimeGPPFactory;
		destroyGPPStub?: () => void;
	}) => void;
	push: (...calls: unknown[]) => number;
	devtools: DevToolsInstance | null;
	/** @internal */
	publishDevToolsLauncher?: PublishDevToolsLauncher;
	ready: () => Promise<ConsentSnapshot>;
	on: <EventName extends keyof ConsentClientEventMap>(
		event: EventName,
		listener: (payload: ConsentClientEventMap[EventName]) => void
	) => Unsubscribe;
	getSnapshot: () => ConsentSnapshot;
	subscribe: (listener: (snapshot: ConsentSnapshot) => void) => Unsubscribe;
	has: ConsentClient['has'];
	hasDecided: () => boolean;
	/** @deprecated Use {@link hasDecided} or {@link has}. Kept for c15t backwards compatibility. */
	hasConsented: () => boolean;
	getDeclaredVendors: ConsentClient['getDeclaredVendors'];
	getOptOutState: ConsentClient['getOptOutState'];
	getVendorChoice: ConsentClient['getVendorChoice'];
	isVendorAllowed: ConsentClient['isVendorAllowed'];
	acceptAll: ConsentClient['acceptAll'];
	rejectAll: ConsentClient['rejectAll'];
	save: ConsentClient['save'];
	saveIAB: ConsentClient['saveIAB'];
	dismissNotice: ConsentClient['dismissNotice'];
	optOut: ConsentClient['optOut'];
	showBanner: () => void;
	openDialog: () => void;
	closeConsentUI: () => void;
	/** @deprecated Use {@link closeConsentUI}. Kept for c15t backwards compatibility. */
	closeDialog: () => void;
	setLanguage: (code: string) => void;
	identify: (user?: KernelUser | null) => Promise<void>;
	mountUI: (options?: ConsentUIOptions) => ConsentUIHandle;
	processIframes: () => void;
	dispose: () => void;
}

type GlobalWindow = Window & {
	[GLOBAL_NAME]?: GlobalApiBase | QueuedCall[] | unknown;
};

const QUEUE_SETUP_METHODS: ReadonlySet<string> = new Set([
	'config',
	'init',
	'on',
	'onInit',
	'provideAgent',
	'provideGPP',
]);

const QUEUE_INIT_METHODS: ReadonlySet<string> = new Set(['subscribe']);

const QUEUE_ACTION_METHODS: ReadonlySet<string> = new Set([
	'acceptAll',
	'closeConsentUI',
	'closeDialog',
	'dismissNotice',
	'identify',
	'mountUI',
	'openDialog',
	'optOut',
	'processIframes',
	'rejectAll',
	'save',
	'saveIAB',
	'setLanguage',
	'showBanner',
]);

const queuedName = function queuedName(call: unknown): string {
	return Array.isArray(call) && typeof call[0] === 'string'
		? call[0]
		: String(call);
};

const reportQueuedFailure = function reportQueuedFailure(
	call: unknown,
	error: unknown
): void {
	// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
	console.error(
		`@inth/sdk: queued inth.${queuedName(call)}() failed; continuing with the rest of the queue.`,
		error
	);
};

const runQueued = async function runQueued(
	api: GlobalApiBase,
	call: QueuedCall
): Promise<void> {
	const [method, ...args] = call;
	const fn = (api as unknown as Record<string, unknown>)[method];
	try {
		await (fn as (...params: unknown[]) => unknown).apply(api, args);
	} catch (error) {
		reportQueuedFailure(call, error);
	}
};

interface ActionChain {
	tail: Promise<void>;
	cancelled: boolean;
}

const actionChains = new WeakMap<GlobalApiBase, ActionChain>();

const reserveActions = function reserveActions(
	api: GlobalApiBase,
	actions: readonly QueuedCall[]
): () => void {
	let chain = actionChains.get(api);
	if (!chain) {
		chain = { cancelled: false, tail: Promise.resolve() };
		actionChains.set(api, chain);
	}
	const current = chain;
	const previous = current.tail;
	const released = createDeferred<undefined>();
	const run = async function run(): Promise<void> {
		await previous;
		await released.promise;
		if (current.cancelled || actions.length === 0) {
			return;
		}
		try {
			await api.ready();
		} catch {
			// The actions still run; the client reports its own errors.
		}
		for (const call of actions) {
			if (current.cancelled) {
				return;
			}
			// oxlint-disable-next-line no-await-in-loop -- Queue order is the contract.
			await runQueued(api, call);
		}
	};
	current.tail = run();
	return function release() {
		released.resolve(undefined);
	};
};

const cancelActions = function cancelActions(api: GlobalApiBase): void {
	const chain = actionChains.get(api);
	if (chain) {
		chain.cancelled = true;
		actionChains.delete(api);
	}
};

const replayQueue = function replayQueue(
	api: GlobalApiBase,
	queue: readonly unknown[]
): void {
	const actions: QueuedCall[] = [];
	const releaseActions = reserveActions(api, actions);
	for (const call of queue) {
		const method = Array.isArray(call) ? call[0] : undefined;
		if (typeof method !== 'string') {
			// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
			console.warn(
				'@inth/sdk: skipped a queued inth entry that is not [method, ...args].',
				call
			);
			continue;
		}
		const queued = call as QueuedCall;
		if (QUEUE_SETUP_METHODS.has(method)) {
			void runQueued(api, queued);
		} else if (QUEUE_INIT_METHODS.has(method)) {
			api.onInit(() => {
				void runQueued(api, queued);
			});
		} else if (QUEUE_ACTION_METHODS.has(method)) {
			actions.push(queued);
		} else if (method === 'syncUserConsent') {
			// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
			console.error(
				'@inth/sdk: `syncUserConsent` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
			);
		} else {
			// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
			console.warn(
				`@inth/sdk: inth.push(['${method}', ...]) is not supported before the tag loads and was skipped. Call it from inth.onInit() instead.`
			);
		}
	}
	releaseActions();
};

/**
 * Put the API on `window.inth`, replaying in order any calls a page queued
 * on the array that was there before the script loaded.
 */
export const installGlobal = function installGlobal<Api extends GlobalApiBase>(
	api: Api
): Api {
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
		return existing as Api;
	}
	target[GLOBAL_NAME] = api;
	if (Array.isArray(existing)) {
		replayQueue(api, existing);
	}
	return api;
};

/**
 * The client behind `window.inth`.
 *
 * - `queue`: no `init()` yet. `on()`, `onInit()`, `ready()` and queued
 *   actions wait for it.
 * - `live`: `client` runs.
 * - `disposed`: `dispose()` ended `client` and rejected the waits it had.
 *   It waits for the next `init()` as `queue` does: `ready()`, `on()`,
 *   `onInit()` and actions made now belong to the next client. Listeners
 *   registered before `dispose()` belonged to the old client and do not
 *   carry over.
 */
const globalMachine = createFSM<
	{ client: ConsentClient | null },
	{ type: 'init'; client: ConsentClient } | { type: 'dispose' },
	Record<'disposed' | 'live' | 'queue', unknown>
>({
	context: { client: null },
	initial: 'queue',
	states: {
		disposed: {
			on: {
				init: ({ event }) => ({
					context: { client: event.client },
					target: 'live',
				}),
			},
		},
		live: {
			on: { dispose: { context: { client: null }, target: 'disposed' } },
		},
		queue: {
			on: {
				dispose: { target: 'disposed' },
				init: ({ event }) => ({
					context: { client: event.client },
					target: 'live',
				}),
			},
		},
	},
});

/**
 * Build the global API object.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function -- The API surface is one object.
export const createGlobalWith = function createGlobalWith(
	context: CreateConsentClientContext,
	createClient: (
		options: ScriptTagClientOptions,
		context: CreateConsentClientContext
	) => ConsentClient,
	supportedMode?: 'hosted' | 'testing',
	readOptions: (
		script: Element | null
	) => ScriptTagClientOptions = readScriptOptions
): GlobalApiBase {
	const script =
		typeof document === 'undefined' ? null : document.currentScript;
	const explicitMode = script?.getAttribute('data-mode');
	if (
		supportedMode &&
		explicitMode !== undefined &&
		explicitMode !== null &&
		explicitMode !== supportedMode
	) {
		throw new Error(
			`@inth/sdk/${supportedMode}: data-mode must be '${supportedMode}' when using this bundle.`
		);
	}
	const scriptOptions = readOptions(script);
	const lifecycle = runFSM(globalMachine);
	const current = (): ConsentClient | null =>
		lifecycle.getSnapshot().context.client;
	const gppModule = createDeferred<{ createGPP: ConsentRuntimeGPPFactory }>();
	// Resolved by `inth.agent.js`. A client with `agent` set mounts the
	// tools once it arrives; pages without the add-on never load it.
	const agentModule = createDeferred<{
		mountConsentAgent: NonNullable<ConsentRuntimeModules['mountAgent']>;
	}>();
	let agentFileRequested = false;
	const loadAgentFile = (): void => {
		if (
			agentFileRequested ||
			script === null ||
			!browserOffersWebMCP() ||
			document.querySelector('script[src*="inth.agent.js"]')
		) {
			return;
		}
		agentFileRequested = true;
		const src = partSrc('agent', script, (script as HTMLScriptElement).src);
		if (src) {
			void appendPartScript(
				src,
				script.getAttribute('data-nonce') ||
					(script as Partial<HTMLOrSVGElement>).nonce ||
					undefined,
				partIntegrity('agent')
			);
		}
	};
	const clientContext: CreateConsentClientContext = {
		...context,
		defaultGPP: true,
		loadGPP: () => gppModule.promise,
		mountAgent: (mountOptions) => {
			let unmount: (() => void) | undefined;
			let stopped = false;
			// The tools are on by default: where they can be used, the tag
			// loads `inth.agent.js` beside itself, as it does its other files.
			loadAgentFile();
			void (async () => {
				const module = await agentModule.promise;
				if (!stopped) {
					unmount = module.mountConsentAgent(mountOptions);
				}
			})();
			return () => {
				stopped = true;
				unmount?.();
			};
		},
		scriptTag: true,
		sdkPackage: '@inth/browser',
	};
	let readyClientDeferred: ReturnType<
		typeof createDeferred<ConsentClient>
	> | null = null;
	const pendingInitListeners = new Set<(created: ConsentClient) => void>();
	const pendingListeners = new Set<(created: ConsentClient) => void>();
	const queuedConfig: ScriptTagClientOptions[] = [];

	const require = function require(): ConsentClient {
		const client = current();
		if (client) {
			return client;
		}
		throw new Error(
			'@inth/sdk: call inth.init() first, or wait for inth.ready().'
		);
	};

	const api: GlobalApiBase = {
		acceptAll: () => require().acceptAll(),
		get client() {
			return current();
		},
		closeConsentUI: () => {
			require().closeConsentUI();
		},
		closeDialog: () => {
			require().closeConsentUI();
		},
		config(options) {
			if (lifecycle.matches('live')) {
				// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
				console.warn(
					'@inth/sdk: inth.config() after init() has no effect; queue it before the tag or pass it to init().'
				);
				return;
			}
			queuedConfig.push(options);
		},
		devtools: null,
		dismissNotice: () => require().dismissNotice(),
		dispose: () => {
			api.devtools?.destroy();
			api.devtools = null;
			cancelActions(api);
			current()?.dispose();
			lifecycle.send({ type: 'dispose' });
			if (readyClientDeferred) {
				const cancelled = readyClientDeferred;
				readyClientDeferred = null;
				const disposedError = new Error(
					`${context.pkg ?? '@inth/sdk'}: client was disposed before ready.`
				);
				disposedError.name = 'ClientDisposedError';
				cancelled.reject(disposedError);
			}
			pendingInitListeners.clear();
			pendingListeners.clear();
		},
		getDeclaredVendors: () => require().getDeclaredVendors(),
		getOptOutState: () => require().getOptOutState(),
		getSnapshot: () => require().getSnapshot(),
		getVendorChoice: () => require().getVendorChoice(),
		has: (condition) => require().has(condition),
		hasConsented: () => require().hasDecided(),
		hasDecided: () => require().hasDecided(),
		get hosting() {
			return current()?.getSnapshot().hosting ?? null;
		},
		identify: (user) => require().identify(user),
		init(options) {
			const running = current();
			if (running) {
				return running;
			}
			const configs = options ? [...queuedConfig, options] : queuedConfig;
			const resolved = configs.reduce(mergeClientOptions, scriptOptions);
			let created: ConsentClient;
			try {
				created = createClient(resolved, clientContext);
			} catch (error) {
				if (readyClientDeferred) {
					const failed = readyClientDeferred;
					readyClientDeferred = null;
					failed.reject(error);
				}
				throw error;
			}
			const initializingReady = readyClientDeferred;
			readyClientDeferred = null;
			const initListeners = [...pendingInitListeners];
			pendingInitListeners.clear();
			lifecycle.send({ client: created, type: 'init' });
			for (const attach of pendingListeners) {
				attach(created);
			}
			pendingListeners.clear();
			created.start();
			initializingReady?.resolve(created);
			for (const notify of initListeners) {
				notify(created);
			}
			return created;
		},
		isVendorAllowed: (vendorId) => require().isVendorAllowed(vendorId),
		get mode() {
			return current()?.mode ?? null;
		},
		mountUI: (options) => require().mountUI(options),
		on(event, listener) {
			const client = current();
			if (client) {
				return client.on(event, listener);
			}
			let unsubscribe: Unsubscribe | null = null;
			const attach = function attach(created: ConsentClient): void {
				unsubscribe = created.on(event, listener);
			};
			pendingListeners.add(attach);
			return function off() {
				pendingListeners.delete(attach);
				unsubscribe?.();
			};
		},
		onInit(listener) {
			const client = current();
			if (client) {
				let cancelled = false;
				queueMicrotask(() => {
					if (!cancelled) {
						listener(client);
					}
				});
				return function off() {
					cancelled = true;
				};
			}
			let cancelled = false;
			const notify = (created: ConsentClient): void => {
				queueMicrotask(() => {
					if (!cancelled) {
						listener(created);
					}
				});
			};
			pendingInitListeners.add(notify);
			return function off() {
				cancelled = true;
				pendingInitListeners.delete(notify);
			};
		},
		openDialog: () => {
			require().openDialog();
		},
		optOut: () => require().optOut(),
		pkg: context.pkg ?? '@inth/sdk',
		processIframes: () => {
			require().processIframes();
		},
		provideAgent(module) {
			agentModule.resolve(module);
		},
		provideGPP(module) {
			gppModule.resolve(module);
		},
		publishDevToolsLauncher: context.publishDevToolsLauncher,
		push(...calls) {
			replayQueue(api, calls);
			return calls.length;
		},
		async ready() {
			const client = current();
			if (client) {
				return client.ready();
			}
			readyClientDeferred ??= createDeferred<ConsentClient>();
			const resolvedClient = await readyClientDeferred.promise;
			return resolvedClient.ready();
		},
		rejectAll: () => require().rejectAll(),
		save: (consents) => require().save(consents),
		saveIAB: () => require().saveIAB(),
		setLanguage: (code) => {
			require().setLanguage(code);
		},
		showBanner: () => {
			require().showBanner();
		},
		subscribe: (listener) => require().subscribe(listener),
		version,
	};
	return api;
};

/**
 * Initialise from the script tag unless the page opted out with `data-manual`.
 */
export const autoInit = function autoInit(
	api: GlobalApiBase
): ConsentClient | null {
	if (typeof document === 'undefined') {
		return null;
	}
	const { manual } = readPageOptions(document.currentScript);
	if (manual || api.client) {
		return api.client;
	}
	return api.init();
};
