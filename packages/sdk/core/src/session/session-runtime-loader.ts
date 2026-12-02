/**
 * On-demand loader for the policies session runtime (`policy-engine` then
 * `session-core`, across two separate tasks) so clean SSR first-paint visits
 * never download `@inth/policy-packs` or `session.ts` until interaction or
 * stored-state reconciliation.
 *
 * Using one canonical dynamic import boundary keeps bundlers from hoisting
 * shared policy/wire modules back into `root-engine`.
 *
 * @packageDocumentation
 * @internal
 */

import type * as SessionCore from './session-core';

/** Shape returned by {@link sessionRuntimeLoader.load}. @internal */
export type SessionRuntimeModule = typeof SessionCore;

let loaded: SessionRuntimeModule | undefined;
let inflight: Promise<SessionRuntimeModule> | undefined;
let customLoader: (() => Promise<SessionRuntimeModule>) | undefined;

const nextTask = (): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, 0);
	});

const defaultLoad = async (): Promise<SessionRuntimeModule> => {
	const { loadSessionCore } = await import('./policy-engine');
	await nextTask();
	return loadSessionCore();
};

const runLoad = async (): Promise<SessionRuntimeModule> => {
	try {
		const mod = await (customLoader ?? defaultLoad)();
		loaded = mod;
		return mod;
	} catch (error: unknown) {
		inflight = undefined;
		throw error;
	}
};

const load = (): Promise<SessionRuntimeModule> => {
	if (loaded) {
		return Promise.resolve(loaded);
	}
	inflight ??= runLoad();
	return inflight;
};

/**
 * Shared loader handle for the policies session runtime.
 * @internal
 */
export const sessionRuntimeLoader = {
	load,
	get module(): SessionRuntimeModule | undefined {
		return loaded;
	},
	setLoader(loader: (() => Promise<SessionRuntimeModule>) | undefined): void {
		customLoader = loader;
	},
};
