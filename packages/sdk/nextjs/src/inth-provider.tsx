'use client';

/**
 * Client root for the Next.js adapter.
 *
 * The consent engine (kernel, persistence, provider runtime) is not in the
 * first-load chunk: `./root-engine` holds it and loads with `import()`.
 *
 * - The server renders the whole root (`EagerRoot`): the banner, its
 *   styles and the scripts the server starts are in the first HTML, as
 *   before, plus the snapshots the page rendered from.
 * - The browser renders the page at once, with Inth's hooks reading those
 *   snapshots. Hook actions ask for the engine and run when it attaches.
 * - When the visitor still has to choose and nothing optional is granted,
 *   nothing the engine does can show before a tap, so it loads after the
 *   page's priority images, or at the first input on the banner. Otherwise
 *   it loads at once.
 * - A root the shell cannot stand in for (an experiment, a network blocker,
 *   `enabled: false`, no server state) waits for the engine before it
 *   hydrates, as a statically imported root would.
 */
import userConfig from '@inth/nextjs/user-config';
import {
	DeferredConsentShell,
	awaitsChoice,
	engineNeededAtLoad,
	iabProviderLoaded,
	liveRootKey,
	learnEngineChunks,
	read,
	recordOnce,
	rootNeedsEngine,
	scriptsNeedEngine,
	startsScriptsWithoutEngine,
	useConsentBootPlan,
	whenIABProviderLoads,
} from '@inth/react/deferred';
import type {
	ConsentBoot,
	DeferredCommitConfig,
	Recorded,
} from '@inth/react/deferred';
import type { FirstPaintPayload } from '@inth/sdk/session';

import { engineNow } from '#engine-now';

import { mergeOptions } from './inth-provider-options.model';
import type { InthProviderProps } from './inth-provider-options.model';
import { NEXT_CHUNKS } from './next-chunks';
import type * as RootEngine from './root-engine';

export type { InthProviderProps } from './inth-provider-options.model';

type EngineModule = typeof RootEngine;

let engineModule: Recorded<EngineModule> | undefined;

/**
 * Imports the engine's chunk. An object, so a test can make the import
 * fail.
 *
 * @internal
 */
export const engineChunk = {
	load: (): Promise<EngineModule> => import('./root-engine'),
};

// In the browser, records the engine's chunk URLs, which the server
// preloads for a later visitor it must serve at once.
const importEngine = recordOnce(() =>
	typeof document === 'undefined'
		? engineChunk.load()
		: learnEngineChunks(() => engineChunk.load(), NEXT_CHUNKS)
);

/** The engine's module, loading once, or again after a failed import. */
const loadEngine = (): Recorded<EngineModule> => {
	if (engineNow) {
		// Outside browser bundles the engine is already in: a server render
		// reads it without suspending.
		engineModule ??= Object.assign(Promise.resolve(engineNow), {
			status: 'fulfilled' as const,
			value: engineNow,
		});
		return engineModule;
	}
	return importEngine();
};

/**
 * Loads `InthProvider`'s engine now. A root that must render its engine at
 * once (a client-only render, or one the shell cannot stand in for) then
 * renders without suspending. Tests use it before a synchronous render.
 *
 * @internal
 */
export const preloadRoot = (): Promise<EngineModule> => loadEngine();

if (typeof document === 'undefined') {
	// A server render finds it loaded instead of suspending the page.
	loadEngine();
} else if (engineNeededAtLoad()) {
	// A visitor the engine must serve at once, or an app that loaded
	// `IABProvider`: start the download as soon as this chunk runs, ahead
	// of hydration.
	loadEngine();
} else {
	// `IABProvider` loading after this chunk needs the engine too: the
	// root renders it eagerly, so its download starts then.
	whenIABProviderLoads(() => {
		loadEngine();
	});
}

/**
 * What a banner choice tapped before the engine loads is recorded with, so
 * it needs no engine (see `@inth/react/deferred`). None when the engine has
 * to record it: persistence off, or a consent source.
 */
const commitConfig = function commitConfig(
	merged: InthProviderProps
): DeferredCommitConfig | undefined {
	const { options, persistence, scriptLoader, scripts } = merged;
	if (persistence === false || options?.consentSource) {
		return undefined;
	}
	return {
		callbacks: options?.callbacks,
		nonce: options?.nonce,
		onDebug: scriptLoader?.onDebug,
		scripts,
		storageConfig:
			(typeof persistence === 'object'
				? persistence.storageConfig
				: undefined) ?? options?.storageConfig,
	};
};

type Plan =
	| { kind: 'eager' }
	| {
			kind: 'shell';
			boot: ConsentBoot;
			defer: boolean;
			startScripts: boolean;
	  };

const extractFirstPaint = (
	merged: InthProviderProps
): FirstPaintPayload | undefined => {
	const optionFirstPaint = merged.options?.firstPaint;
	if (optionFirstPaint && !('gates' in optionFirstPaint)) {
		return optionFirstPaint;
	}
	if (
		merged.state &&
		typeof (merged.state as PromiseLike<unknown>).then !== 'function'
	) {
		return (merged.state as { initialFirstPaint?: FirstPaintPayload })
			.initialFirstPaint;
	}
	return undefined;
};

/**
 * Restores `snapshot.gates` to a `Map` after JSON round-tripping through
 * `script[data-inth-boot]`, so contract-2 gate checks and plain-script
 * starters never crash on a plain `{}` object.
 */
const hydrateBootSnapshot = <Snapshot extends ConsentBoot['s']>(
	snapshot: Snapshot,
	firstPaint: FirstPaintPayload | undefined
): Snapshot => {
	if (snapshot.contract !== 2 || snapshot.gates instanceof Map) {
		return snapshot;
	}
	const gates = new Map<
		string,
		{ nextChangeAt: string | null; open: boolean; reasons: readonly never[] }
	>();
	const open = new Set(firstPaint?.open);
	const nextChangeAt = firstPaint?.nextChangeAt ?? null;
	for (const key of new Set([...(firstPaint?.operations ?? []), ...open])) {
		gates.set(key, {
			nextChangeAt: open.has(key) ? nextChangeAt : null,
			open: open.has(key),
			reasons: [],
		});
	}
	for (const [purpose, allowed] of Object.entries(
		snapshot.effectivePermissions ?? {}
	)) {
		const key = `purpose:${purpose}`;
		if (!gates.has(key)) {
			gates.set(key, {
				nextChangeAt: allowed ? nextChangeAt : null,
				open: allowed === true,
				reasons: [],
			});
		}
	}
	return { ...snapshot, gates: gates as Snapshot['gates'] };
};

const hydrateBoot = (
	boot: ConsentBoot,
	firstPaint: FirstPaintPayload | undefined
): ConsentBoot => ({
	...boot,
	r: boot.r ? hydrateBootSnapshot(boot.r, firstPaint) : undefined,
	s: hydrateBootSnapshot(boot.s, firstPaint),
});

/** How the browser renders this root, decided at its first render. */
const planRoot = function planRoot(
	merged: InthProviderProps & { options?: InthProviderProps['options'] },
	// `useConsentBootPlan` gives the boot data only to the mount that
	// hydrates the server's HTML: a remount after a client-side navigation
	// gets `null` and takes the eager engine.
	rawBoot: ConsentBoot | null,
	firstPaint: FirstPaintPayload | undefined
): Plan {
	const { state } = merged;
	const boot = rawBoot ? hydrateBoot(rawBoot, firstPaint) : null;
	const snapshot = boot && (boot.r ?? boot.s);
	if (
		!snapshot ||
		state === undefined ||
		rootNeedsEngine(merged) ||
		// IAB state lives in `IABProvider`'s handle on the engine's kernel,
		// which a stand-in cannot serve.
		snapshot.model === 'iab' ||
		iabProviderLoaded()
	) {
		return { kind: 'eager' };
	}
	const serverStart = merged.scriptLoader?.serverStart !== false;
	// A returning visitor who chose: the shell starts the plain scripts
	// their choice allows, and the engine waits for the priority images.
	const startScripts = startsScriptsWithoutEngine(snapshot);
	return {
		boot: boot as ConsentBoot,
		// A script the loader may run now would wait for the trigger. The
		// shell starts the root's plain `scripts` itself only with a commit
		// path to read them from.
		defer:
			(awaitsChoice(snapshot) || startScripts) &&
			!scriptsNeedEngine(
				merged.scripts,
				snapshot,
				serverStart,
				startScripts && commitConfig(merged) !== undefined
			),
		kind: 'shell',
		startScripts,
	};
};

const ClientRoot = (props: InthProviderProps) => {
	const config = props.config ?? userConfig;
	const merged = {
		...config,
		...props,
		options: mergeOptions(config?.options, props.options),
	};
	const resolvedFirstPaint = extractFirstPaint(merged);
	const plan = useConsentBootPlan((boot) =>
		planRoot(merged, boot, resolvedFirstPaint)
	);
	if (plan.kind === 'eager') {
		const { EagerRoot } = read(loadEngine());
		return <EagerRoot {...props} />;
	}
	return (
		<DeferredConsentShell
			boot={plan.boot}
			commit={commitConfig(merged)}
			defer={plan.defer}
			live={liveRootKey(merged)}
			loadEngine={loadEngine}
			startScripts={plan.startScripts}
			options={{ ...(merged.options ?? {}), firstPaint: resolvedFirstPaint }}
			prefetch={merged.state}
			renderEngine={(engine: EngineModule, attach, committed) => (
				<engine.DeferredEngineRoot
					{...props}
					attach={attach}
					committed={committed}
				/>
			)}
		>
			{props.children}
		</DeferredConsentShell>
	);
};

/**
 * Mounts the consent provider for a Next.js app. Render it once, near the
 * top of the tree. It reads `inth.config.ts` itself, so a Server Component
 * layout renders it directly with the `state` it resolved.
 *
 * Props win over the config's browser options of the same name. `options`
 * merges one key at a time, and `options.callbacks` one callback at a time.
 *
 * The consent engine loads after the page. Components under the root that
 * call Inth's hooks render from the server's consent state until then, and
 * their actions run once it has loaded. For a visitor the banner asks to
 * choose, it loads after the page's priority images, or at the first tap.
 *
 * @throws {Error} When `manifest()` or `hosted()` has no backend URL: no
 * `inth.config.ts` sets one and neither `NEXT_PUBLIC_INTH_PROJECT_URL` nor
 * `NEXT_PUBLIC_C15T_BACKEND_URL` is set.
 * `local()` needs none.
 *
 * @example
 * ```tsx
 * // app/layout.tsx (Server Component)
 * import { ConsentBanner, ConsentDialog, InthProvider } from '@inth/nextjs';
 * import { resolveConsent } from '@inth/nextjs/server';
 *
 * export default function RootLayout({ children }) {
 *   return (
 *     <html lang="en">
 *       <body>
 *         <InthProvider state={resolveConsent()}>
 *           {children}
 *           <ConsentBanner />
 *           <ConsentDialog />
 *         </InthProvider>
 *       </body>
 *     </html>
 *   );
 * }
 * ```
 */
export const InthProvider = (props: InthProviderProps) => {
	if (typeof document === 'undefined') {
		const { EagerRoot } = read(loadEngine());
		return <EagerRoot {...props} />;
	}
	return <ClientRoot {...props} />;
};
