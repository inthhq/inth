'use client';

import userConfig from '@inth/nextjs/user-config';
import { rootNeedsEngine, streamsSurfaces } from '@inth/react/deferred';
import type { DeferredCommitted, DeferredEngine } from '@inth/react/deferred';
import {
	createStreamedStateContract,
	DeferredEngineHost,
	FirstPaintAfterPage,
	firstPaintOf,
	preloadScriptLoader,
	readFulfilledState,
	serverFirstPaintOf,
	settledState,
	shouldPreloadScriptLoader,
	StreamedFirstPaintContext,
} from '@inth/react/deferred/engine';
import { InthProvider as ReactProvider } from '@inth/react/provider';
import type {
	InthProviderMode,
	InthProviderOptions as ReactProviderOptions,
} from '@inth/react/provider';
import {
	assertRemovedOptionsAbsent,
	sessionRuntimeLoader,
} from '@inth/sdk/session';
import type { SessionRuntimeModule } from '@inth/sdk/session';
import { Suspense, useEffect, useState } from 'react';

import type { ConsentConfig } from './config';
import { readProjectUrlFromEnv } from './config';
import type {
	ConsentClientOptions,
	ConsentState,
} from './consent-client-options.model';
import { mergeOptions } from './inth-provider-options.model';
import type { InthProviderProps } from './inth-provider-options.model';
import { NEXT_CHUNKS } from './next-chunks';

export {
	ConsentBanner,
	preloadServerContainer,
	preloadStreamedFirstPaint,
} from '@inth/react/deferred/engine';

declare const process: { env: { NODE_ENV?: string } };

/**
 * Loads `@inth/policies` then the consent session in two separate tasks
 * through `sessionRuntimeLoader` when a live `ConsentSession` is needed.
 *
 * @internal
 */
export const sessionChunk = {
	load: (): Promise<SessionRuntimeModule> => sessionRuntimeLoader.load(),
};

let warnedMissingConfig = false;

const warnMissingConfig = function warnMissingConfig(): void {
	if (warnedMissingConfig) {
		return;
	}
	warnedMissingConfig = true;
	console.warn(
		'[inth] InthProvider found no config. Export `defineConsentConfig()` as the default export of inth.config.ts at the project root and wrap next.config.ts in `withConsentManifest()`, or pass `config`.'
	);
};

const isPromiseLike = (value: unknown): value is Promise<ConsentState> =>
	typeof (value as PromiseLike<unknown> | undefined)?.then === 'function';

const resolveProjectUrl = function resolveProjectUrl(
	config: ConsentConfig | undefined,
	options: ConsentClientOptions['options']
): string | undefined {
	if (config?.proxy && config.routePrefix) {
		return config.routePrefix;
	}
	const mode = options?.mode ?? config?.mode;
	if (
		mode &&
		typeof mode === 'object' &&
		mode.type === 'manifest' &&
		'projectUrl' in mode &&
		typeof mode.projectUrl === 'string'
	) {
		return mode.projectUrl;
	}
	return config?.projectUrl ?? readProjectUrlFromEnv();
};

const preloadedStreamStates = new WeakSet<Promise<ConsentState>>();

// oxlint-disable-next-line complexity -- Merges config, props, and server state into ReactProviderOptions.
const useRootOptions = function useRootOptions(props: InthProviderProps) {
	const config = props.config ?? userConfig;
	if (
		process.env.NODE_ENV !== 'production' &&
		!config &&
		!props.options?.mode &&
		!props.options?.contract
	) {
		warnMissingConfig();
	}
	const {
		children,
		clearOnRevocation,
		networkBlocker,
		options,
		persistence,
		scriptLoader,
		scripts,
		state,
		vendors,
	} = {
		...config,
		...props,
		options: mergeOptions(config?.options, props.options),
	};
	assertRemovedOptionsAbsent(options, '@inth/nextjs');

	const pending = isPromiseLike(state);
	const initialFulfilled = readFulfilledState(state);
	const [streamedState, setStreamedState] = useState<ConsentState | undefined>(
		() => initialFulfilled
	);
	useEffect(() => {
		if (!pending || !isPromiseLike(state)) {
			return;
		}
		let active = true;
		void (async () => {
			const resolved = await settledState(state);
			if (active) {
				setStreamedState(resolved);
			}
		})();
		return () => {
			active = false;
		};
	}, [pending, state]);

	const resolvedState = pending
		? (initialFulfilled ?? streamedState)
		: (state as ConsentState | undefined);

	const mode: InthProviderMode | undefined = options?.mode ?? config?.mode;
	const projectUrl = resolveProjectUrl(config, options);
	const routePrefix = config?.routePrefix;
	const mergedOverrides =
		resolvedState?.initialOverrides || options?.overrides
			? { ...resolvedState?.initialOverrides, ...options?.overrides }
			: undefined;

	// oxlint-disable-next-line react/hook-use-state -- Created once, at mount.
	const [streamedContract] = useState(() => {
		if (
			!pending ||
			initialFulfilled !== undefined ||
			options?.contract !== undefined ||
			(mode && typeof mode === 'object' && mode.type === 'testing') ||
			!isPromiseLike(state)
		) {
			return undefined;
		}
		return createStreamedStateContract(
			settledState(state),
			(resolved) => ({
				mode,
				overrides:
					resolved?.initialOverrides || options?.overrides
						? { ...resolved?.initialOverrides, ...options?.overrides }
						: undefined,
				projectUrl,
				routePrefix,
				// A first paint given as an option reaches the kernel directly.
				...serverFirstPaintOf(
					options?.firstPaint ? undefined : resolved?.initialFirstPaint
				),
			}),
			{
				onIdentityTokenExpired: options?.onIdentityTokenExpired,
				pkg: '@inth/nextjs',
			}
		);
	});

	// Preload `@inth/sdk/modules/script-loader` during render (before commit /
	// hydration) when first paint or `enabled: false` already allows a script.
	if (typeof document !== 'undefined' && scripts?.length) {
		const checkOptions = {
			consentSource: options?.consentSource,
			enabled: options?.enabled,
			persistence,
			scripts,
			storageConfig: options?.storageConfig,
		};
		if (options?.enabled === false) {
			preloadScriptLoader();
		} else if (!pending || resolvedState) {
			if (
				shouldPreloadScriptLoader({
					...checkOptions,
					firstPaint: firstPaintOf(options?.firstPaint, resolvedState),
				})
			) {
				preloadScriptLoader();
			}
		} else if (isPromiseLike(state) && !preloadedStreamStates.has(state)) {
			preloadedStreamStates.add(state);
			void (async () => {
				const resolved = await settledState(state);
				if (
					shouldPreloadScriptLoader({
						...checkOptions,
						firstPaint: firstPaintOf(options?.firstPaint, resolved),
					})
				) {
					preloadScriptLoader();
				}
			})();
		}
	}

	const providerOptions: ReactProviderOptions = {
		...options,
		__debugPkg: '@inth/nextjs',
		clearOnRevocation,
		contract: options?.contract ?? streamedContract,
		experiment: resolvedState?.experiment ?? options?.experiment,
		firstPaint: options?.firstPaint ?? resolvedState?.initialFirstPaint,
		mode,
		networkBlocker,
		overrides: mergedOverrides,
		persistence,
		projectUrl,
		routePrefix,
		scriptLoader,
		scripts,
		user: options?.user ?? resolvedState?.initialUser,
		vendors,
	};
	// The scripts the Inth server lists start from the HTML too.
	const serverStart = Boolean(
		(scripts?.length || options?.remoteScripts === true) &&
		state !== undefined &&
		scriptLoader?.serverStart !== false
	);
	// What `ConsentBanner` waits for on the server while `state` streams.
	const surfaceStream = streamsSurfaces(state, options)
		? settledState(state as Promise<ConsentState>)
		: undefined;
	return { children, providerOptions, serverStart, state, surfaceStream };
};

const AfterPage = ({
	options,
	serverStart,
	state,
}: {
	options: ReactProviderOptions;
	serverStart: boolean;
	state: ConsentState | Promise<ConsentState> | undefined;
}) => (
	<FirstPaintAfterPage
		bootData={state !== undefined}
		chunks={NEXT_CHUNKS}
		options={options}
		preload={rootNeedsEngine({
			clearOnRevocation: options.clearOnRevocation,
			networkBlocker: options.networkBlocker,
			options,
		})}
		serverStart={serverStart}
		state={state}
	/>
);

/** @internal */
export const EagerRoot = (props: InthProviderProps) => {
	const { children, providerOptions, serverStart, state, surfaceStream } =
		useRootOptions(props);
	return (
		<StreamedFirstPaintContext.Provider value={surfaceStream}>
			<ReactProvider options={providerOptions}>
				{children}
				<Suspense fallback={null}>
					<AfterPage
						options={providerOptions}
						serverStart={serverStart}
						state={state}
					/>
				</Suspense>
			</ReactProvider>
		</StreamedFirstPaintContext.Provider>
	);
};

/** @internal */
export const DeferredEngineRoot = (
	props: InthProviderProps & {
		attach: (engine: DeferredEngine) => void;
		committed?: DeferredCommitted;
	}
) => {
	const { providerOptions, serverStart, state } = useRootOptions(props);
	return (
		<DeferredEngineHost
			attach={props.attach}
			committed={props.committed}
			options={providerOptions}
		>
			<AfterPage
				options={providerOptions}
				serverStart={serverStart}
				state={state}
			/>
		</DeferredEngineHost>
	);
};
