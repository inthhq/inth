/**
 * The kernel a deferred root renders in the browser before the consent
 * engine has loaded.
 *
 * Reads come from the snapshot the server rendered with. Setters queue and
 * replay on the engine's kernel once it attaches; commands ask for the
 * engine and resolve with its result, or reject when it fails to load.
 * Once attached, every property read goes to the engine's kernel, and
 * subscribers hear about the switch. The object stays the same throughout,
 * so a component or script loader that took it at setup keeps working.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	ConsentKernel,
	ConsentSnapshot,
	KernelActiveUI,
	KernelEvent,
} from '../consent-kernel.model';
import { runFSM } from '../libs/run-fsm';
import {
	commitDeferredFirstPaintTap,
	getKernelSession,
	onKernelSession,
	registerSessionKernel,
	wakeKernelSession,
} from '../session/session-kernel-bridge';
import { createFSM } from '../vendor/xstate-fsm';

/** @internal */
export interface StandInKernelOptions {
	/** The snapshot reads return until the engine attaches. */
	snapshot: ConsentSnapshot;
	/**
	 * The snapshot the server rendered the page from, when it differs from
	 * `snapshot`: a surface that hydrates late must match that HTML.
	 */
	serverSnapshot?: ConsentSnapshot;
	/**
	 * Starts loading the engine, if it is not loading yet. A load that
	 * fails must call the handle's `fail`, or the commands waiting for it
	 * never settle.
	 */
	requestEngine: () => void;
	/**
	 * The runtime's `webMCP` option, on when omitted. Where the browser
	 * offers WebMCP, stand-in tools register at once and the first call
	 * starts the engine; elsewhere nothing loads.
	 */
	webMCP?: unknown;
	/**
	 * Runs a command called before the engine attached without waiting for
	 * it, such as a save the shell can commit at once. Returns `undefined`
	 * to wait for the engine; `engine` runs it there.
	 */
	early?: (
		name: string,
		args: unknown[],
		engine: () => Promise<unknown>
	) => Promise<unknown> | undefined;
	/**
	 * `set.activeUI` before the engine shows the surface at once, without
	 * loading the engine. `true` by default; `false` queues it for the
	 * engine like any other setter.
	 */
	localSurfaces?: boolean;
	/** Hears a surface `set.activeUI` showed before the engine. */
	onSurface?: (activeUI: KernelActiveUI) => void;
}

/** @internal */
export interface StandInKernelHandle {
	/** The kernel to render. Stable for the runtime's lifetime. */
	readonly kernel: ConsentKernel;
	/** Resolves when the engine first attaches. */
	readonly ready: Promise<void>;
	readonly attached: () => boolean;
	/** The engine's kernel, once attached. */
	readonly engine: () => ConsentKernel | undefined;
	/** Route the kernel to the engine's. Call again when it changes. */
	attach: (engine: ConsentKernel) => void;
	/**
	 * The engine failed to load: commands waiting for it reject, so an
	 * answer that hid the banner shows it again. The next command asks for
	 * the engine again.
	 */
	fail: (error: unknown) => void;
	/**
	 * Take a choice recorded without the engine: reads return `snapshot`
	 * and listeners hear it, then `events` go to the stand-in's event
	 * listeners. The snapshot already committed is not announced again.
	 * Refused (`false`) once the engine has attached or the stand-in was
	 * disposed.
	 */
	commit: (
		snapshot: ConsentSnapshot,
		events: readonly KernelEvent[]
	) => boolean;
	/**
	 * Replace the snapshot reads return until the engine attaches, as when a
	 * client-rendered root learns the policy from a prefetched `/v1/consent/init`.
	 * Ignored once attached.
	 */
	setSnapshot: (snapshot: ConsentSnapshot) => void;
	/** Setter calls waiting for the engine, in order. */
	readonly pending: () => readonly { name: string; args: unknown[] }[];
	/**
	 * Stops forwarding the engine's notifications and drops the event
	 * subscriptions made through the stand-in. Commands waiting for the
	 * engine reject, and so do later ones while no engine attached; an
	 * engine that attaches after it is ignored.
	 */
	dispose: () => void;
	/**
	 * Unregister the stand-in consent tools, for a host that keeps its
	 * stand-in across a remount and drops the tools when it unmounts.
	 * `dispose` does this too.
	 */
	releaseTools: () => void;
}

/**
 * The key of a stand-in's `() => Promise<void>` that waits for its engine,
 * global so every copy of the SDK on the page finds it.
 *
 * @internal
 */
export const WHEN_ENGINE: unique symbol = Symbol.for('inth.kernel.whenEngine');

/**
 * Whether stand-in consent tools register before the engine: `webMCP` is on
 * (the default) and the browser offers WebMCP.
 *
 * @internal
 */
export const toolStubsWanted = function toolStubsWanted(
	webMCP: unknown
): boolean {
	const offers = (host: unknown) =>
		typeof (host as { modelContext?: { registerTool?: unknown } } | undefined)
			?.modelContext?.registerTool === 'function';
	return (
		webMCP !== false &&
		(offers(globalThis.document) || offers(globalThis.navigator))
	);
};

/**
 * Register stand-in consent tools when {@link toolStubsWanted}, loading
 * them on demand; `wake` starts the deferred engine on the first call and
 * resolves with the kernel the tools mount on.
 *
 * @returns Unregister.
 * @internal
 */
export const mountToolStubsOnDemand = function mountToolStubsOnDemand(
	webMCP: unknown,
	wake: () => Promise<ConsentKernel>
): () => void {
	if (!toolStubsWanted(webMCP)) {
		return () => undefined;
	}
	let stop: (() => void) | undefined;
	let stopped = false;
	const mount = async () => {
		const { mountConsentToolStubs } = await import('../agent/tool-stubs');
		if (!stopped) {
			stop = mountConsentToolStubs({ wake });
		}
	};
	void mount();
	return () => {
		stopped = true;
		stop?.();
	};
};

/** Commands that answer the prompt: the banner hides when one is called. */
const ANSWERS: ReadonlySet<string> = new Set(['save', 'dismissNotice']);

/**
 * Setters that queue without loading the engine: registrations a module
 * makes when it mounts, such as a script loader's categories. A visitor
 * the engine waits for has granted nothing optional, so they change
 * nothing until it loads.
 */
const QUIET_SETTERS: ReadonlySet<string> = new Set([
	'registerConsentCategories',
	'vendors',
]);

type AnyFunction = (...args: unknown[]) => unknown;

const NOTHING = (): void => undefined;

const disposedError = (): Error =>
	new Error('The consent runtime was disposed.');

const toDisposed = { target: 'disposed' } as const;

/**
 * Where the stand-in is in its handover. `preEngine` and `failed` read the
 * server's snapshot and queue setters; a command in `failed` asks for the
 * engine again. `attached` routes to the engine's kernel, and `attach`
 * there swaps it. `disposed` is final and keeps the engine, if one came.
 */
const standInMachine = createFSM<
	{ engine: ConsentKernel | null; error: unknown },
	| { type: 'request' }
	| { type: 'fail'; error: unknown }
	| { type: 'attach'; engine: ConsentKernel }
	| { type: 'dispose' },
	Record<'attached' | 'disposed' | 'failed' | 'preEngine', unknown>
>({
	context: { engine: null, error: undefined },
	initial: 'preEngine',
	states: {
		attached: {
			on: {
				attach: ({ event }) => ({ context: { engine: event.engine } }),
				dispose: toDisposed,
			},
		},
		disposed: {},
		failed: {
			on: {
				attach: ({ event }) => ({
					context: { engine: event.engine },
					target: 'attached',
				}),
				dispose: toDisposed,
				request: { target: 'preEngine' },
			},
		},
		preEngine: {
			on: {
				attach: ({ event }) => ({
					context: { engine: event.engine },
					target: 'attached',
				}),
				dispose: toDisposed,
				fail: ({ event }) => ({
					context: { error: event.error },
					target: 'failed',
				}),
			},
		},
	},
});

/** An object whose every property is a function made by `make`, cached. */
const functionTable = function functionTable<Table extends object>(
	make: (name: string) => AnyFunction
): Table {
	const cache = new Map<string, AnyFunction>();
	return new Proxy({} as Table, {
		get(_target, key) {
			if (typeof key !== 'string') {
				return undefined;
			}
			let value = cache.get(key);
			if (!value) {
				value = make(key);
				cache.set(key, value);
			}
			return value;
		},
	});
};

/** The same frozen copy of `snapshot` with `activeUI`, while the input holds. */
const withActiveUI = function withActiveUI() {
	let from: ConsentSnapshot | undefined;
	let copy: ConsentSnapshot | undefined;
	return (snapshot: ConsentSnapshot, activeUI: KernelActiveUI) => {
		if (from !== snapshot || copy?.activeUI !== activeUI) {
			from = snapshot;
			copy = Object.freeze({ ...snapshot, activeUI });
		}
		return copy;
	};
};

/**
 * Creates the stand-in kernel.
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One kernel and its engine handover.
export const createStandInKernel = function createStandInKernel(
	options: StandInKernelOptions
): StandInKernelHandle {
	const serverSnapshot = options.serverSnapshot ?? options.snapshot;
	let base = options.snapshot;
	let resolveReady: () => void = () => undefined;
	const ready = new Promise<void>((resolve) => {
		resolveReady = resolve;
	});
	const listeners = new Set<(snapshot: ConsentSnapshot) => void>();
	/** Commands waiting for the engine, settled by `attach` or `fail`. */
	const waiting = new Set<{
		resolve: () => void;
		reject: (error: unknown) => void;
	}>();
	const settleWaiting = (error?: unknown): void => {
		const settled = [...waiting];
		waiting.clear();
		for (const waiter of settled) {
			if (error === undefined) {
				waiter.resolve();
			} else {
				waiter.reject(error);
			}
		}
	};
	const queued: ((kernel: ConsentKernel) => void)[] = [];
	const pending: { name: string; args: unknown[] }[] = [];
	const eventListeners = new Set<{
		type: string;
		listener: (event: KernelEvent) => void;
	}>();
	/** Every `events.on` made through the stand-in, so dispose can end it. */
	const subscriptions = new Set<() => void>();
	let committed: ConsentSnapshot | null = null;
	// The events object listeners were last moved from (`kernel-events-swaps`).
	let lastEvents: ConsentKernel['events'] | undefined;
	// A surface shown before the engine, over the snapshot reads return.
	// The same object for the same input, as `useSyncExternalStore` compares.
	let shown: KernelActiveUI | undefined;
	const showing = withActiveUI();
	const withShown = (snapshot: ConsentSnapshot): ConsentSnapshot =>
		shown === undefined || snapshot.activeUI === shown
			? snapshot
			: showing(snapshot, shown);
	// Answers called before the engine attached, still running. While any
	// is, a snapshot that still shows the banner reads as dismissed: the
	// tap hid it, and the engine has not applied the choice yet.
	let answering = 0;
	const dismissing = withActiveUI();
	const dismissed = (snapshot: ConsentSnapshot): ConsentSnapshot =>
		answering === 0 || snapshot.activeUI !== 'banner'
			? snapshot
			: dismissing(snapshot, 'none');
	const handover = runFSM(standInMachine, {
		attached: ({ context: { engine } }, scope) => {
			if (!engine) {
				return;
			}
			// oxlint-disable-next-line no-use-before-define -- Runs on attach, after construction.
			scope.onExit(engine.subscribe(notify));
			// Forward live session creation from the attached engine kernel to
			// any optional module (such as IABProvider) registered on the stand-in.
			// oxlint-disable-next-line no-use-before-define -- Runs on attach, after construction.
			scope.onExit(onKernelSession(engine, notifySessionCreated));
			// The page's `kernel-events-swaps` set (`surface-session/session.ts`),
			// read off the global without an import: one would split a shared
			// module into its own first-load chunk.
			// oxlint-disable-next-line no-use-before-define -- Runs on attach, after construction.
			const from = lastEvents ?? stub.events;
			lastEvents = engine.events;
			const swaps = (
				globalThis as unknown as Record<
					symbol,
					| Set<
							(
								from: ConsentKernel['events'],
								to: ConsentKernel['events']
							) => void
					  >
					| undefined
				>
			)[Symbol.for('inth.kernel-events-swaps')];
			for (const swap of [...(swaps ?? [])]) {
				swap(from, engine.events);
			}
			// The handover itself: a no-op when an engine replaces another.
			eventListeners.clear();
			pending.length = 0;
			for (const call of queued.splice(0)) {
				call(engine);
			}
			if (shown !== undefined) {
				if (engine.getSnapshot().activeUI !== shown) {
					engine.set.activeUI(shown);
				}
				shown = undefined;
			}
			resolveReady();
			settleWaiting();
			// oxlint-disable-next-line no-use-before-define -- Runs on attach, after construction.
			notify();
		},
		disposed: ({ context: { engine } }) => {
			listeners.clear();
			for (const unsubscribe of [...subscriptions]) {
				unsubscribe();
			}
			queued.length = 0;
			pending.length = 0;
			if (!engine) {
				settleWaiting(disposedError());
			}
		},
		failed: ({ context: { error } }) => {
			settleWaiting(error ?? new Error('The consent engine failed to load.'));
		},
	});
	const engineOf = (): ConsentKernel | null =>
		handover.getSnapshot().context.engine;
	/** Ask for the engine; a command after a failed load asks again. */
	const requestEngine = (): void => {
		handover.send({ type: 'request' });
		options.requestEngine();
	};

	const beforeEngine = (): ConsentSnapshot => withShown(committed ?? base);
	const read = (): ConsentSnapshot => {
		const engine = engineOf();
		return dismissed(engine ? engine.getSnapshot() : beforeEngine());
	};
	let last = read();
	const notify = (): void => {
		const snapshot = read();
		if (snapshot === last) {
			return;
		}
		last = snapshot;
		for (const listener of [...listeners]) {
			listener(snapshot);
		}
	};

	const later = async function later<Result>(
		run: (attached: ConsentKernel) => Result
	): Promise<Awaited<Result>> {
		if (!engineOf()) {
			if (handover.matches('disposed')) {
				throw disposedError();
			}
			// Wait before asking: an engine already loaded attaches at once.
			const attached = new Promise<void>((resolve, reject) => {
				waiting.add({ reject, resolve });
			});
			requestEngine();
			await attached;
		}
		return (await run(engineOf() as ConsentKernel)) as Awaited<Result>;
	};

	const set = functionTable<ConsentKernel['set']>((name) => (...args) => {
		const call = (kernel: ConsentKernel) =>
			(kernel.set as unknown as Record<string, AnyFunction>)[name]?.(...args);
		const engine = engineOf();
		if (engine) {
			return call(engine);
		}
		if (handover.matches('disposed')) {
			return undefined;
		}
		if (name === 'activeUI' && options.localSurfaces !== false) {
			shown = args[0] as KernelActiveUI;
			notify();
			options.onSurface?.(read().activeUI);
			return undefined;
		}
		queued.push(call);
		pending.push({ args, name });
		if (!QUIET_SETTERS.has(name)) {
			requestEngine();
		}
		return undefined;
	});

	const commands = functionTable<ConsentKernel['commands']>((name) => {
		const call = (kernel: ConsentKernel, args: unknown[]) =>
			(kernel.commands as unknown as Record<string, AnyFunction>)[name]?.(
				...args
			);
		const run = (...args: unknown[]) => {
			const engine = engineOf();
			if (engine) {
				return call(engine, args);
			}
			const onEngine = () => later((attached) => call(attached, args));
			return options.early?.(name, args, onEngine) ?? onEngine();
		};
		if (!ANSWERS.has(name)) {
			return run;
		}
		return async (...args: unknown[]) => {
			if (engineOf() && answering === 0) {
				return run(...args);
			}
			answering += 1;
			notify();
			try {
				return await run(...args);
			} finally {
				answering -= 1;
				notify();
			}
		};
	});

	const stub: ConsentKernel = {
		commands,
		dispose: () => undefined,
		events: {
			on(type, listener) {
				if (handover.matches('disposed')) {
					return NOTHING;
				}
				let live = true;
				let off: (() => void) | undefined;
				const local = {
					listener: listener as (event: KernelEvent) => void,
					type,
				};
				eventListeners.add(local);
				// oxlint-disable-next-line promise/prefer-await-to-then -- Subscribes once the engine attaches.
				void ready.then(() => {
					if (live) {
						off = engineOf()?.events.on(type, listener);
					}
				});
				const unsubscribe = () => {
					live = false;
					eventListeners.delete(local);
					subscriptions.delete(unsubscribe);
					off?.();
				};
				subscriptions.add(unsubscribe);
				return unsubscribe;
			},
		},
		getRecordsGeneration: () => 0,
		getServerSnapshot: () => serverSnapshot,
		getSnapshot: read,
		refresh: beforeEngine,
		set,
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		// Written like `set`'s calls, so the first load compresses the two together.
		syncUserConsent(...args) {
			const call = (kernel: ConsentKernel) => kernel.syncUserConsent(...args);
			const engine = engineOf();
			if (engine) {
				return call(engine);
			}
			if (handover.matches('disposed')) {
				return false;
			}
			queued.push(call);
			pending.push({ args, name: 'syncUserConsent' });
			requestEngine();
			return false;
		},
	};

	// Asks for the engine and settles once it attaches, or rejects when it
	// fails to load. Attached, reads go to the engine, which has no such key.
	Object.defineProperty(stub, WHEN_ENGINE, {
		configurable: true,
		value: () => later(() => undefined),
	});

	// Stand-in consent tools while the engine waits: the first tool call
	// wakes it, as a visitor's first tap does.
	const stopToolStubs = mountToolStubsOnDemand(options.webMCP, async () => {
		await later(() => undefined);
		// oxlint-disable-next-line no-use-before-define -- Runs on a tool call, after construction.
		return kernel;
	});

	const SESSION_BRIDGE_SYMBOL = Symbol.for('inth.sessionKernelBridge');
	const notifySessionCreated = registerSessionKernel(
		stub,
		() => {
			const engine = engineOf();
			return engine ? getKernelSession(engine) : null;
		},
		async () => {
			const engine = engineOf();
			if (engine) {
				return wakeKernelSession(engine);
			}
			if (handover.matches('disposed')) {
				return null;
			}
			try {
				await later(() => undefined);
			} catch {
				return null;
			}
			const attached = engineOf();
			return attached ? wakeKernelSession(attached) : null;
		},
		(action, actionAt) => {
			const engine = engineOf();
			return engine
				? commitDeferredFirstPaintTap(engine, action, actionAt)
				: false;
		}
	);

	const kernel = new Proxy(stub, {
		get(target, key) {
			if (key === SESSION_BRIDGE_SYMBOL) {
				return (target as unknown as Record<symbol, unknown>)[key];
			}
			// Subscribers stay on the stand-in, which forwards the engine's
			// notifications, so they survive the engine swapping kernels.
			// The server snapshot stays the one the server rendered with.
			const name = key as keyof ConsentKernel;
			if (
				name === 'subscribe' ||
				name === 'getServerSnapshot' ||
				name === 'getSnapshot' ||
				name === 'commands'
			) {
				return target[name];
			}
			return (engineOf() ?? target)[name];
		},
	});

	return {
		attach(engine) {
			handover.send({ engine, type: 'attach' });
		},
		attached: () => engineOf() !== null,
		commit(snapshot, events) {
			if (!handover.matches('preEngine', 'failed')) {
				return false;
			}
			// The commit's snapshot carries the surface a choice leaves, even
			// when it is the snapshot already committed.
			if (snapshot !== committed || shown !== undefined) {
				committed = snapshot;
				shown = undefined;
				notify();
			}
			for (const event of events) {
				for (const entry of [...eventListeners]) {
					if (entry.type === event.type) {
						entry.listener(event);
					}
				}
			}
			return true;
		},
		dispose() {
			stopToolStubs();
			handover.send({ type: 'dispose' });
		},
		engine: () => engineOf() ?? undefined,
		fail(error) {
			handover.send({ error, type: 'fail' });
		},
		kernel,
		pending: () => pending,
		ready,
		releaseTools: stopToolStubs,
		setSnapshot(next) {
			if (handover.matches('preEngine', 'failed') && next !== base) {
				base = next;
				notify();
			}
		},
	};
};
