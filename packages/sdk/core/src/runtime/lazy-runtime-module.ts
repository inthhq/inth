/**
 * Runtime module factories that load their module on demand.
 *
 * The runtime calls each module factory synchronously while it mounts.
 * Importing every factory statically puts every module in the first-load
 * chunk, including the ones a page never configures. {@link lazyRuntimeModule}
 * keeps the synchronous call and moves the module behind a dynamic
 * `import()` the caller writes: the handle comes back at once, queues calls
 * made before the module lands and replays them in order once it does. The
 * same precedent as `createLazyIABFactory`, and for the same reason the
 * loader is injected: core holds no `import()` of its own modules, so a
 * bundler never splits them for a host that loads them statically.
 *
 * Only a configured module loads: a page without `networkBlocker` never
 * fetches the blocker. What a lazy module changes is when it starts:
 *
 * - script loader: consented scripts mount once the chunk lands;
 * - network blocker: matching requests stay held (the runtime holds them
 *   from construction) until the chunk lands and decides them;
 * - iframe blocker: gated frames with a `src` load until it lands, unless
 *   the host pauses them itself (React watches for them);
 * - clear on revocation: it waits for the policy anyway;
 * - persistence: stored choices apply once the chunk lands, so a returning
 *   visitor can see the prompt for that long. Prefer the static factory.
 *
 * The revocation reload watcher has no lazy factory: it must observe the
 * first save. `createWindowDebug` shares its module with the mode
 * resolver the runtime imports anyway, so a lazy one would save nothing.
 *
 * @example
 * ```ts
 * import { watchRevocationReload } from '@inth/sdk-core';
 * import { createPersistence } from '@inth/sdk-core/modules/persistence';
 * import { createWindowDebug } from '@inth/sdk-core/modules/window-debug';
 * import {
 *   createConsentProviderRuntime,
 *   lazyRuntimeModule,
 * } from '@inth/sdk-core/runtime';
 *
 * const runtime = createConsentProviderRuntime(options, {
 *   createClearOnRevocation: lazyRuntimeModule(() =>
 *     import('@inth/sdk-core/modules/clear-on-revocation').then(
 *       (module) => module.createClearOnRevocation
 *     )
 *   ),
 *   createIframeBlocker: lazyRuntimeModule(() =>
 *     import('@inth/sdk-core/modules/iframe-blocker').then(
 *       (module) => module.createIframeBlocker
 *     )
 *   ),
 *   createNetworkBlocker: lazyRuntimeModule(() =>
 *     import('@inth/sdk-core/modules/network-blocker').then(
 *       (module) => module.createNetworkBlocker
 *     )
 *   ),
 *   createPersistence,
 *   createScriptLoader: lazyRuntimeModule(() =>
 *     import('@inth/sdk-core/modules/script-loader').then(
 *       (module) => module.createScriptLoader
 *     )
 *   ),
 *   createWindowDebug,
 *   watchRevocationReload,
 * });
 * ```
 */

import { isProductionBuild } from '../libs/is-production';
import { runFSM } from '../libs/run-fsm';
import { createFSM } from '../vendor/xstate-fsm';

const LOADED = Symbol('inth-lazy-module-loaded');

interface ModuleHandle {
	dispose: () => void;
}

const toDisposed = { context: { inner: null }, target: 'disposed' } as const;

/**
 * One lazy module. `loading` owns one import, `failed` waits for the
 * browser to come back online to load again, and `loaded` owns the module
 * it created, which it disposes on the way to `disposed`.
 */
const lazyModuleMachine = createFSM<
	{ inner: ModuleHandle | null },
	| { type: 'loaded'; inner: ModuleHandle }
	| { type: 'failed' }
	| { type: 'retry' }
	| { type: 'dispose' },
	Record<'disposed' | 'failed' | 'loaded' | 'loading', unknown>
>({
	context: { inner: null },
	initial: 'loading',
	states: {
		disposed: {},
		failed: { on: { dispose: toDisposed, retry: { target: 'loading' } } },
		loaded: { on: { dispose: toDisposed } },
		loading: {
			on: {
				dispose: toDisposed,
				failed: { target: 'failed' },
				loaded: ({ event }) => ({
					context: { inner: event.inner },
					target: 'loaded',
				}),
			},
		},
	},
});

const warnInDevelopment = function warnInDevelopment(
	message: string,
	error: unknown
): void {
	if (!isProductionBuild()) {
		console.warn(message, error);
	}
};

/**
 * Run `next` once a module handle from {@link lazyRuntimeModule} has loaded
 * (or its first load failed), the point from which it is subscribed to the
 * kernel; at once for a handle that was real from the start. Lets a module
 * that must subscribe after another wait for it, and a caller find out that
 * a module it waits for did not load.
 *
 * @param handle - A module handle, lazy or not.
 * @internal
 */
export const afterModuleLoaded = function afterModuleLoaded(
	handle: { dispose: () => void } | null | undefined,
	next: () => void
): void {
	const loaded = (handle as { [LOADED]?: Promise<void> } | null | undefined)?.[
		LOADED
	];
	if (!loaded) {
		next();
		return;
	}
	void (async () => {
		await loaded;
		next();
	})();
};

/**
 * Wrap a module factory so the module loads on first use.
 *
 * The returned factory starts the import when it is called and returns a
 * stand-in handle at once. Until the module lands, every method call on
 * the stand-in is queued and returns `undefined` (so `hydrate()` and
 * `reconcile()` read as "nothing changed"); after that, calls go straight
 * to the real handle. `dispose()` before the module lands cancels it. A
 * module that fails to load leaves the stand-in inert, warns with the error
 * outside production, and loads again the next time the browser comes back
 * online.
 *
 * @param load - Resolves the module's factory, usually through `import()`.
 * @returns A factory with the same signature.
 */
export const lazyRuntimeModule = function lazyRuntimeModule<
	Options,
	Handle extends { dispose: () => void },
>(
	load: () => Promise<(options: Options) => Handle>
): (options: Options) => Handle {
	return (options) => {
		const queued: [PropertyKey, unknown[]][] = [];
		const callOn = (
			inner: ModuleHandle,
			method: PropertyKey,
			args: unknown[]
		): unknown =>
			(inner as unknown as Record<PropertyKey, (...a: unknown[]) => unknown>)[
				method
			]?.(...args);
		// Settles when the first load does, whatever its outcome.
		let firstSettled: () => void = () => undefined;
		const loaded = new Promise<void>((resolve) => {
			firstSettled = resolve;
		});
		const lifecycle = runFSM(lazyModuleMachine, {
			disposed: () => {
				queued.length = 0;
			},
			failed: (_snapshot, scope) => {
				// A chunk that failed for lack of a network loads once there is
				// one again.
				if (typeof window !== 'undefined') {
					scope.listen(window, 'online', () => {
						lifecycle.send({ type: 'retry' });
					});
				}
			},
			loaded: ({ context: { inner } }, scope) => {
				if (!inner) {
					return;
				}
				scope.onExit(() => inner.dispose());
				// Each queued call on its own: one that throws neither drops the
				// calls after it nor reads as a failed load.
				for (const [method, args] of queued.splice(0)) {
					try {
						callOn(inner, method, args);
					} catch (error) {
						warnInDevelopment(
							'inth: a call queued for a runtime module threw.',
							error
						);
					}
				}
			},
			loading: (_snapshot, scope) => {
				// Called at once, as before; a loader that throws rejects instead,
				// so the outcome always arrives after the runner exists.
				let loading: Promise<(options: Options) => Handle>;
				try {
					loading = load();
				} catch (error) {
					loading = Promise.reject(error);
				}
				const attempt = async (): Promise<void> => {
					try {
						const create = await loading;
						if (scope.active) {
							const inner = create(options);
							lifecycle.send({ inner, type: 'loaded' });
							// A factory that returns another lazy handle, such as a held
							// module, loads when that handle does.
							await (inner as { [LOADED]?: Promise<void> })[LOADED];
						}
					} catch (error) {
						// Inert: the page works without the module. Say why, since a
						// failed chunk or a factory that throws is otherwise silent.
						warnInDevelopment(
							'inth: a runtime module failed to load and stays inactive.',
							error
						);
						if (scope.active) {
							lifecycle.send({ type: 'failed' });
						}
					} finally {
						firstSettled();
					}
				};
				void attempt();
			},
		});
		return new Proxy({} as Handle, {
			get(_target, method) {
				if (method === LOADED) {
					return loaded;
				}
				if (method === 'dispose') {
					return () => {
						lifecycle.send({ type: 'dispose' });
					};
				}
				return (...args: unknown[]) => {
					const { inner } = lifecycle.getSnapshot().context;
					if (inner) {
						return callOn(inner, method, args);
					}
					if (!lifecycle.matches('disposed')) {
						queued.push([method, args]);
					}
					return undefined;
				};
			},
		});
	};
};
