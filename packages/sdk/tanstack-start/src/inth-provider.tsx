'use client';

/**
 * Client root for the TanStack Start adapter.
 *
 * The consent engine (kernel, persistence, provider runtime) is not in the
 * first-load chunk: `./root-engine` holds it and loads with `import()`.
 *
 * - The server renders the whole root (`EagerRoot`): the banner, its
 *   styles and the scripts the server starts are in the first HTML, plus
 *   the snapshots the page rendered from.
 * - The browser renders the page at once, with Inth's hooks reading those
 *   snapshots. Hook actions ask for the engine and run when it attaches.
 * - When the visitor still has to choose and nothing optional is granted,
 *   nothing the engine does can show before a tap, so it loads after the
 *   page's priority images, or at the first input or scroll. A tap on
 *   the banner before then is held, and the banner replays it once the
 *   engine attaches, so nothing is recorded before the engine loads.
 *   Otherwise the engine loads at once.
 * - A root the shell cannot stand in for (an experiment option, a network
 *   blocker, `enabled: false`, IAB, or shared HTML with no boot data, such
 *   as the static root's `{}`) waits for the engine before it hydrates, as
 *   a statically imported root would.
 */
import {
	DeferredConsentShell,
	awaitsChoice,
	engineNeededAtLoad,
	iabProviderLoaded,
	liveRootKey,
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

import type { InthProviderProps } from './inth-provider-options.model';
import type * as RootEngine from './root-engine';

export type {
	InthProviderOptions,
	InthProviderProps,
} from './inth-provider-options.model';

type EngineModule = typeof RootEngine;

let engineModule: Recorded<EngineModule> | undefined;
// No learned preload, as the Next.js root has: Vite's native `import()`
// adds no `<script>` elements, so the only scripts a recording would
// catch are the consent-gated ones Inth starts meanwhile.
const importEngine = recordOnce(() => import('./root-engine'));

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
	props: InthProviderProps
): DeferredCommitConfig | undefined {
	const { options, persistence, scriptLoader, scripts } = props;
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
	props: InthProviderProps
): FirstPaintPayload | undefined => {
	const optionFirstPaint = props.options?.firstPaint;
	if (optionFirstPaint && !('gates' in optionFirstPaint)) {
		return optionFirstPaint;
	}
	if (
		props.state &&
		typeof (props.state as PromiseLike<unknown>).then !== 'function'
	) {
		return (props.state as { initialFirstPaint?: FirstPaintPayload })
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
	props: InthProviderProps,
	// `useConsentBootPlan` gives the boot data only to the mount that
	// hydrates the server's HTML: a remount after a client-side navigation
	// gets `null` and takes the eager engine.
	rawBoot: ConsentBoot | null,
	firstPaint: FirstPaintPayload | undefined
): Plan {
	const boot = rawBoot ? hydrateBoot(rawBoot, firstPaint) : null;
	const snapshot = boot && (boot.r ?? boot.s);
	if (
		!snapshot ||
		rootNeedsEngine(props) ||
		// IAB state lives in `IABProvider`'s handle on the engine's kernel,
		// which a stand-in cannot serve.
		snapshot.model === 'iab' ||
		iabProviderLoaded()
	) {
		return { kind: 'eager' };
	}
	// A returning visitor who chose: the shell starts the plain scripts
	// their choice allows, and the engine waits for the priority images.
	const startScripts = startsScriptsWithoutEngine(snapshot);
	return {
		boot: boot as ConsentBoot,
		// A script the loader may run now would wait for the trigger.
		// The shell starts the root's plain `scripts` itself only with a
		// commit path to read them from.
		defer:
			(awaitsChoice(snapshot) || startScripts) &&
			!scriptsNeedEngine(
				props.scripts,
				snapshot,
				props.scriptLoader?.serverStart !== false,
				startScripts && commitConfig(props) !== undefined
			),
		kind: 'shell',
		startScripts,
	};
};

const ClientRoot = (props: InthProviderProps) => {
	const resolvedFirstPaint = extractFirstPaint(props);
	const plan = useConsentBootPlan((boot) =>
		planRoot(props, boot, resolvedFirstPaint)
	);
	if (plan.kind === 'eager') {
		const { EagerRoot } = read(loadEngine());
		return <EagerRoot {...props} />;
	}
	return (
		<DeferredConsentShell
			boot={plan.boot}
			commit={commitConfig(props)}
			defer={plan.defer}
			live={liveRootKey(props)}
			loadEngine={loadEngine}
			startScripts={plan.startScripts}
			options={{ ...(props.options ?? {}), firstPaint: resolvedFirstPaint }}
			prefetch={props.state}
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
 * Wraps the app in a consent provider seeded with the server-resolved state.
 *
 * The consent engine loads after the page. Components under the root that
 * call Inth's hooks render from the server's consent state until then, and
 * their actions run once it has loaded. For a visitor the banner asks to
 * choose, it loads after the page's priority images, or at the first input
 * or scroll; a banner tap before then is replayed once it has loaded.
 *
 * @example
 * ```tsx
 * // src/routes/__root.tsx
 * import { InthProvider } from '@inth/tanstack-start';
 *
 * function RootComponent() {
 *   const { consent } = Route.useLoaderData();
 *   return (
 *     <InthProvider state={consent}>
 *       <Outlet />
 *     </InthProvider>
 *   );
 * }
 * ```
 *
 * @example
 * ```tsx
 * // Stream the page without waiting for the consent backend.
 * export const Route = createRootRoute({
 *   ...consentLoaderOptions,
 *   loader: () => ({ consent: getConsentState() }),
 *   component: RootComponent,
 * });
 * ```
 *
 * @throws {Error} When the mode needs a backend URL and neither the state
 * nor `consentManifest()` provides one.
 */
export const InthProvider = (props: InthProviderProps) => {
	if (typeof document === 'undefined') {
		const { EagerRoot } = read(loadEngine());
		return <EagerRoot {...props} />;
	}
	return <ClientRoot {...props} />;
};
