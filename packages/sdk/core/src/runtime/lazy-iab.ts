/**
 * A `createIAB` factory that loads `@inth/sdk/iab` on demand.
 *
 * The runtime takes `createIAB` as an injected factory — `@inth/sdk/iab`
 * depends on `@inth/sdk/engine`, so core cannot import it — and calls it
 * synchronously while mounting. A framework package that imports
 * `createIAB` statically puts the whole TCF implementation in the chunk
 * every app loads, including the sites that never turn IAB on. Wrapping
 * the import in this factory keeps the synchronous call site and moves the
 * bytes behind a dynamic `import()`: the handle comes back immediately and
 * forwards to the real one once the module resolves.
 *
 * The window between the two is closed by {@link LazyIABFactory.whenReady}:
 * a surface awaits it before rendering against the handle, so it never
 * reads methods that have not arrived.
 *
 * @example
 * ```ts
 * const iab = createLazyIABFactory(() => import('@inth/sdk-iab'));
 * const runtime = createConsentRuntime({
 *   createIAB: iab.create,
 *   iab: { cmpId: 123 },
 *   mode: hosted({ projectUrl: '/api/inth' }),
 * });
 * runtime.start();
 * await iab.whenReady();
 * ```
 */

import { runFSM } from '../libs/run-fsm';
import { createFSM } from '../vendor/xstate-fsm';
import type {
	ConsentRuntimeIABFactory,
	ConsentRuntimeIABHandle,
} from './consent-runtime.model';

/**
 * Resolves the `createIAB` export.
 *
 * Normally `() => import('@inth/sdk/iab')`; injected so tests and alternative
 * CMP implementations can supply their own.
 */
export type IABModuleLoader = () => Promise<{
	createIAB: ConsentRuntimeIABFactory;
}>;

/** A lazy `createIAB` plus a way to wait for its pending loads. */
export interface LazyIABFactory {
	/** Pass this as the runtime's `createIAB`. */
	create: ConsentRuntimeIABFactory;
	/**
	 * Resolves once every load started so far has settled.
	 *
	 * Never rejects: a failed load leaves IAB inert rather than breaking
	 * the page.
	 */
	whenReady: () => Promise<void>;
}

/**
 * Build an IAB factory that loads its implementation on demand.
 *
 * @param load - Resolves the module exporting `createIAB`.
 * @returns The factory and its readiness signal.
 */
/** Handle methods a surface may call before the CMP module has loaded. */
const QUEUED_METHODS = new Set<keyof ConsentRuntimeIABHandle>([
	'acceptAll',
	'generateTCString',
	'rejectAll',
	'save',
	'setAdTechProviderConsent',
	'setPurposeConsent',
	'setPurposeLegitimateInterest',
	'setPurposeObjection',
	'setSpecialFeatureOptIn',
	'setVendorConsent',
	'setVendorLegitimateInterest',
]);

const toDisposed = { context: { inner: null }, target: 'disposed' } as const;

/**
 * One lazy CMP. `loading` owns the import, `loaded` owns the CMP it
 * created and the subscriptions forwarded to it, and `failed` keeps the
 * error so calls queued while loading reject with it. There is no retry.
 */
const lazyIABMachine = createFSM<
	{ inner: ConsentRuntimeIABHandle | null; error: unknown },
	| { type: 'loaded'; inner: ConsentRuntimeIABHandle }
	| { type: 'failed'; error: unknown }
	| { type: 'dispose' },
	Record<'disposed' | 'failed' | 'loaded' | 'loading', unknown>
>({
	context: { error: undefined, inner: null },
	initial: 'loading',
	states: {
		disposed: {},
		failed: { on: { dispose: toDisposed } },
		loaded: { on: { dispose: toDisposed } },
		loading: {
			on: {
				dispose: toDisposed,
				failed: ({ event }) => ({
					context: { error: event.error },
					target: 'failed',
				}),
				loaded: ({ event }) => ({
					context: { inner: event.inner },
					target: 'loaded',
				}),
			},
		},
	},
});

export const createLazyIABFactory = function createLazyIABFactory(
	load: IABModuleLoader
): LazyIABFactory {
	let ready: Promise<unknown> = Promise.resolve();

	const create: ConsentRuntimeIABFactory = function create(options) {
		const pendingSubscribers = new Set<() => void>();
		const innerUnsubscribes = new Map<() => void, () => void>();
		let settleLoad: () => void = () => undefined;
		const pending = new Promise<void>((resolve) => {
			settleLoad = resolve;
		});

		const lifecycle = runFSM(lazyIABMachine, {
			disposed: () => {
				pendingSubscribers.clear();
			},
			loaded: ({ context: { inner } }, scope) => {
				if (!inner) {
					return;
				}
				scope.onExit(() => {
					for (const unsub of innerUnsubscribes.values()) {
						unsub();
					}
					innerUnsubscribes.clear();
					inner.dispose();
				});
				for (const listener of pendingSubscribers) {
					const unsub = inner.subscribe?.(listener);
					if (unsub) {
						innerUnsubscribes.set(listener, unsub);
					}
					listener();
				}
			},
			loading: (_snapshot, scope) => {
				// A loader that throws rejects instead, so the outcome always
				// arrives after the runner exists.
				let loading: ReturnType<IABModuleLoader>;
				try {
					loading = load();
				} catch (error) {
					loading = Promise.reject(error);
				}
				const attempt = async (): Promise<void> => {
					try {
						const { createIAB } = await loading;
						if (scope.active) {
							lifecycle.send({ inner: createIAB(options), type: 'loaded' });
						}
					} catch (error) {
						// A failed load leaves IAB unmounted; the rest of the page works.
						if (scope.active) {
							lifecycle.send({ error, type: 'failed' });
						}
					} finally {
						settleLoad();
					}
				};
				void attempt();
			},
		});
		const innerOf = (): ConsentRuntimeIABHandle | null =>
			lifecycle.getSnapshot().context.inner;
		const failed = (): boolean => lifecycle.matches('failed');
		const previous = ready;
		ready = (async () => {
			await previous;
			await pending;
		})();

		return new Proxy({} as ConsentRuntimeIABHandle, {
			get(_target, property) {
				if (property === 'dispose') {
					return () => {
						lifecycle.send({ type: 'dispose' });
					};
				}
				if (property === 'getState') {
					return function readLazyState() {
						return innerOf()?.getState?.() ?? null;
					};
				}
				if (property === 'subscribe') {
					return (listener: () => void) => {
						const inner = innerOf();
						if (inner) {
							return inner.subscribe?.(listener) ?? (() => undefined);
						}
						pendingSubscribers.add(listener);
						return () => {
							pendingSubscribers.delete(listener);
							innerUnsubscribes.get(listener)?.();
							innerUnsubscribes.delete(listener);
						};
					};
				}
				// Readiness travels with the handle, not with the factory: a
				// surface that borrowed this runtime from another package has
				// no access to the loader that created it.
				if (property === 'whenReady') {
					return async () => {
						await pending;
						await innerOf()?.whenReady?.();
					};
				}
				const source = innerOf() as Record<string, unknown> | null;
				if (source) {
					const value = source[property as string];
					return typeof value === 'function' ? value.bind(source) : value;
				}
				// A server-rendered surface is interactive before the module
				// lands. Queue the call instead of dropping it, so an early
				// Accept still records consent once the real handle exists, and
				// rejects when the module fails to load, so it is not lost
				// silently.
				if (
					!failed() &&
					typeof property === 'string' &&
					QUEUED_METHODS.has(property as keyof ConsentRuntimeIABHandle)
				) {
					return async (...args: unknown[]) => {
						await pending;
						const { error, inner } = lifecycle.getSnapshot().context;
						if (failed()) {
							throw error ?? new Error('The IAB module failed to load.');
						}
						const target = inner as Record<string, unknown> | null;
						const method = target?.[property];
						return typeof method === 'function'
							? method.apply(target, args)
							: undefined;
					};
				}
				return undefined;
			},
			has(_target, property) {
				const inner = innerOf();
				return (
					property === 'dispose' ||
					property === 'whenReady' ||
					(inner
						? property in inner
						: !failed() &&
							QUEUED_METHODS.has(property as keyof ConsentRuntimeIABHandle))
				);
			},
		});
	};

	return {
		create,
		async whenReady() {
			await ready;
		},
	};
};

/** The IAB actions a framework's IAB surface state exposes. */
export type IABSurfaceActions = Pick<
	Required<ConsentRuntimeIABHandle>,
	| 'acceptAll'
	| 'rejectAll'
	| 'save'
	| 'setAdTechProviderConsent'
	| 'setPurposeConsent'
	| 'setPurposeLegitimateInterest'
	| 'setPurposeObjection'
	| 'setSpecialFeatureOptIn'
	| 'setVendorConsent'
	| 'setVendorLegitimateInterest'
>;

/**
 * The actions of an IAB surface state, forwarded to the runtime's handle.
 * Without a handle they do nothing. A lazy handle queues them until
 * `@inth/sdk/iab` lands.
 */
export const iabSurfaceActions = function iabSurfaceActions(
	handle: ConsentRuntimeIABHandle | null | undefined
): IABSurfaceActions {
	return {
		acceptAll: () => handle?.acceptAll(),
		rejectAll: () => handle?.rejectAll(),
		save: async () => {
			await handle?.save();
		},
		setAdTechProviderConsent: (id, value) =>
			handle?.setAdTechProviderConsent?.(id, value),
		setPurposeConsent: (id, value) => handle?.setPurposeConsent(id, value),
		setPurposeLegitimateInterest: (id, value) =>
			handle?.setPurposeLegitimateInterest(id, value),
		setPurposeObjection: (id, objected) =>
			handle?.setPurposeObjection(id, objected),
		setSpecialFeatureOptIn: (id, value) =>
			handle?.setSpecialFeatureOptIn(id, value),
		setVendorConsent: (id, value) => handle?.setVendorConsent(id, value),
		setVendorLegitimateInterest: (id, value) =>
			handle?.setVendorLegitimateInterest(id, value),
	};
};
