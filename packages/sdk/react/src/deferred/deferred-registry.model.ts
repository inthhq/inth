/**
 * Which kernels in context are a deferred root's stand-in, and the modules
 * its engine offers. Small and dependency-free, so a module hook can check
 * it without pulling the stand-in's code or plain-script helpers into its
 * first-load chunk.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type * as ScriptLoaderModule from '@inth/sdk/modules/script-loader';

/** Imperative plain-script helpers registered by roots that start scripts ahead of the loader. @internal */
export interface PlainScriptOps {
	changed: (
		scripts: readonly Script[],
		owned: ReadonlyMap<string, string>
	) => readonly string[];
	claim: (
		scripts: readonly Script[],
		owned: Map<string, string>
	) => readonly string[];
	isPlain: (script: Script) => boolean;
	release: (keys: Iterable<string>) => void;
}

/**
 * Loaders the engine's chunk offers. A module imported from there finds
 * the engine's modules already loaded, so the bundler does not copy them
 * into a chunk of its own, as it would for an import from the first-load
 * chunk.
 *
 * @internal
 */
/** Handle returned while holding the script loader chunk until a script may run. @internal */
export interface DeferredScriptHold {
	readonly open: Promise<boolean>;
	check: () => void;
	release: () => void;
}

export interface DeferredModules {
	/**
	 * Declares `scripts` to `kernel` as the script loader would when it
	 * mounts them (categories, vendors), for a hook that holds the loader
	 * back. Returns what takes the vendors back.
	 */
	declareScripts: (
		kernel: ConsentKernel,
		scripts: readonly Script[]
	) => () => void;
	holdScriptLoader?: (
		kernel: ConsentKernel,
		read: () => readonly Script[]
	) => DeferredScriptHold;
	loadScriptLoader: () => Promise<typeof ScriptLoaderModule>;
	releasePlainScripts?: (keys: Iterable<string>) => void;
	startPlainScripts?: (
		scripts: readonly Script[],
		snapshot: ConsentSnapshot,
		owned: Map<string, string>
	) => void;
}

/**
 * The script loader's module. The one `import()` of it under a deferred
 * root, in the first-load chunk, so the engine and a commit made before it
 * load the same chunk.
 *
 * @internal
 */
let requested: Promise<typeof ScriptLoaderModule> | undefined;

export const loadDeferredScriptLoader = (): Promise<
	typeof ScriptLoaderModule
> => {
	requested ??= (async () => {
		try {
			return await import('@inth/sdk/modules/script-loader');
		} catch (error) {
			// A failed chunk is asked for again next time.
			requested = undefined;
			throw error;
		}
	})();
	return requested;
};

/**
 * Whether this page already asked for the script loader through
 * {@link loadDeferredScriptLoader}, such as a preload ahead of hydration.
 * The engine's own import (`DeferredModules`) fetches another chunk list,
 * so a hook that finds one requested keeps to it.
 *
 * @internal
 */
export const deferredScriptLoaderRequested = (): boolean =>
	requested !== undefined;

/** @internal */
export interface DeferredEntry {
	ready: Promise<DeferredModules>;
	request: () => void;
	current: () => ConsentKernel | undefined;
	/** Resolves when a loader may run: a choice was committed, or attach. */
	scripts: Promise<void>;
	/** The scripts each waiting `useScriptLoader` currently passes. */
	sources?: Map<() => readonly Script[], Map<string, string> | undefined>;
	/** Plain-script ownership helpers registered with `start`. */
	plainOps?: PlainScriptOps;
	/** Starts plain scripts a committed choice allows, before the loader. */
	start?: (scripts: readonly Script[]) => readonly string[] | undefined;
}

const engines = new WeakMap<ConsentKernel, DeferredEntry>();

/** @internal */
export const deferredEntryOf = function deferredEntryOf(
	kernel: ConsentKernel
): DeferredEntry | undefined {
	return engines.get(kernel);
};

/** @internal */
export const markDeferredKernel = function markDeferredKernel(
	kernel: ConsentKernel,
	ready: Promise<DeferredModules>,
	request: () => void,
	current: () => ConsentKernel | undefined,
	// oxlint-disable-next-line promise/prefer-await-to-then -- Settles with `ready`.
	scripts: Promise<void> = ready.then(() => undefined)
): void {
	engines.set(kernel, { current, ready, request, scripts });
};

/**
 * For a stand-in kernel: resolves once a script loader may run on it, when
 * a banner choice was committed without the engine or the engine attached.
 *
 * @returns A promise for a stand-in kernel, else `undefined`.
 * @internal
 */
export const deferredScriptsReady = function deferredScriptsReady(
	kernel: ConsentKernel
): Promise<void> | undefined {
	return engines.get(kernel)?.scripts;
};

/**
 * The engine's modules, for a deferred root's stand-in kernel. They
 * resolve once its engine attached, so nothing loads before the engine.
 *
 * @returns A promise for a stand-in kernel, else `undefined`.
 * @internal
 */
export const deferredModules = function deferredModules(
	kernel: ConsentKernel
): Promise<DeferredModules> | undefined {
	return engines.get(kernel)?.ready;
};

/**
 * Starts loading a deferred root's engine now, for a stand-in kernel.
 * Does nothing for any other kernel, or when the engine is loading.
 *
 * @internal
 */
export const requestDeferredEngine = function requestDeferredEngine(
	kernel: ConsentKernel
): void {
	engines.get(kernel)?.request();
};

/**
 * The engine's kernel a deferred root's stand-in currently routes to.
 * Modules that key state by kernel (vendor ownership, script diagnostics)
 * register on it, as the engine's own modules do, so both see one key.
 *
 * @returns The engine's kernel once attached; else `undefined`.
 * @internal
 */
export const attachedKernel = function attachedKernel(
	kernel: ConsentKernel
): ConsentKernel | undefined {
	return engines.get(kernel)?.current();
};

/**
 * Tells a deferred root which scripts a `useScriptLoader` waiting on its
 * stand-in will run, so a banner commit can start them before the
 * loader's chunk arrives. Does nothing for any other kernel.
 *
 * @param scripts - Returns the hook's current scripts.
 * @returns Stops telling.
 * @internal
 */
export const registerDeferredScripts = function registerDeferredScripts(
	kernel: ConsentKernel,
	scripts: () => readonly Script[],
	owned?: Map<string, string>
): () => void {
	const entry = engines.get(kernel);
	if (!entry) {
		return () => undefined;
	}
	entry.sources ??= new Map();
	entry.sources.set(scripts, owned);
	return () => {
		entry.sources?.delete(scripts);
	};
};

/**
 * The scripts every waiting `useScriptLoader` under a stand-in passes.
 *
 * @returns The scripts, empty for any other kernel.
 * @internal
 */
export const deferredScripts = function deferredScripts(
	kernel: ConsentKernel
): Script[] {
	return [...(engines.get(kernel)?.sources?.keys() ?? [])].flatMap((get) =>
		get()
	);
};

/** @internal */
export const plainScriptOps = function plainScriptOps(
	kernel: ConsentKernel
): PlainScriptOps | undefined {
	return engines.get(kernel)?.plainOps;
};

/**
 * Whether a deferred root starts plain scripts without its engine: a
 * choice was committed, or the stored one already allows them.
 *
 * @returns `false` for any other kernel.
 * @internal
 */
export const startsDeferredScripts = function startsDeferredScripts(
	kernel: ConsentKernel
): boolean {
	return Boolean(engines.get(kernel)?.start);
};

/**
 * Starts the plain scripts a deferred root's committed choice allows, ahead
 * of the script loader's chunk, which adopts them. Does nothing for any
 * other kernel.
 *
 * @returns The resource keys it inserted, which the caller owns until its
 * loader adopts them.
 * @internal
 */
export const startDeferredScripts = function startDeferredScripts(
	kernel: ConsentKernel,
	scripts: readonly Script[]
): readonly string[] {
	return engines.get(kernel)?.start?.(scripts) ?? [];
};
