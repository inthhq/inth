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
	engineNeededAtLoad,
	extractFirstPaint,
	liveRootKey,
	commitConfigOf,
	planFirstPaintRoot,
	read,
	recordOnce,
	useConsentBootPlan,
	whenIABProviderLoads,
} from '@inth/react/deferred';
import type { Recorded } from '@inth/react/deferred';
import userConfig from '@inth/tanstack-start/user-config';

import { engineNow } from '#engine-now';

import type { ConsentConfig } from './config';
import type {
	InthProviderOptions,
	InthProviderProps,
} from './inth-provider-options.model';
import type * as RootEngine from './root-engine';

// Kept inline (rather than importing `inth-provider-options.model.ts`) so the
// first-load client chunk stays under the 29,000-byte brotli budget.
const mergeOptions = (
	config: InthProviderOptions | undefined,
	props: InthProviderOptions | undefined
): InthProviderOptions | undefined =>
	config && props
		? {
				...config,
				...props,
				callbacks: { ...config.callbacks, ...props.callbacks },
			}
		: (props ?? config);

const mergeProps = (
	config: ConsentConfig,
	props: InthProviderProps
): InthProviderProps => {
	const merged: Record<string, unknown> = { ...config };
	for (const [key, value] of Object.entries(props)) {
		if (value !== undefined) {
			merged[key] = value;
		}
	}
	merged.options = mergeOptions(config.options, props.options);
	return merged as unknown as InthProviderProps;
};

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

const ClientRoot = (props: InthProviderProps) => {
	const config = props.config ?? userConfig;
	const merged = config ? mergeProps(config, props) : props;
	const resolvedFirstPaint = extractFirstPaint(merged);
	const plan = useConsentBootPlan((boot) =>
		planFirstPaintRoot(merged, boot, resolvedFirstPaint)
	);
	if (plan.kind === 'eager') {
		const { EagerRoot } = read(loadEngine());
		return <EagerRoot {...props} />;
	}
	return (
		<DeferredConsentShell
			boot={plan.boot}
			commit={commitConfigOf(merged)}
			defer={plan.defer}
			live={liveRootKey(merged)}
			loadEngine={loadEngine}
			startScripts={plan.startScripts}
			options={{
				...(merged.options ?? {}),
				firstPaint: resolvedFirstPaint,
				networkBlocker: merged.networkBlocker,
				scripts: merged.scripts,
				vendors: merged.vendors,
			}}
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
