'use client';

import { streamsSurfaces } from '@inth/react/deferred';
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
import { projectUrl as generatedProjectUrl } from '@inth/sdk/generated';
import { assertRemovedOptionsAbsent } from '@inth/sdk/session';
import userConfig from '@inth/tanstack-start/user-config';
import { Suspense, useEffect, useState } from 'react';

import {
	isPending,
	mergeProviderProps,
	startsFromHTML,
} from './inth-provider-options.model';
import type { InthProviderProps } from './inth-provider-options.model';
import type { ConsentState } from './server';

export {
	ConsentBanner,
	preloadServerContainer,
	preloadStreamedFirstPaint,
} from '@inth/react/deferred/engine';

const preloadedStreamStates = new WeakSet<Promise<ConsentState>>();

// oxlint-disable-next-line complexity -- Merges loader state and props into ReactProviderOptions.
const useRootOptions = function useRootOptions(rawProps: InthProviderProps) {
	const {
		clearOnRevocation,
		configMode,
		networkBlocker,
		options,
		persistence,
		projectUrl: configProjectUrl,
		routePrefix: configRoutePrefix,
		scriptLoader,
		scripts,
		state,
		vendors,
	} = mergeProviderProps(rawProps, rawProps.config ?? userConfig);
	assertRemovedOptionsAbsent(options, '@inth/tanstack-start');
	const pending = isPending(state);
	const initialFulfilled = readFulfilledState(state);
	const [streamedState, setStreamedState] = useState<ConsentState | undefined>(
		() => initialFulfilled
	);
	useEffect(() => {
		if (!pending || !isPending(state)) {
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
		: (state as ConsentState);

	const mode: InthProviderMode | undefined =
		options?.mode ??
		resolvedState?.mode ??
		(configMode as InthProviderMode | undefined);
	const projectUrl =
		resolvedState?.projectUrl ?? configProjectUrl ?? generatedProjectUrl;
	const routePrefix = resolvedState?.routePrefix ?? configRoutePrefix;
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
			(options?.mode &&
				typeof options.mode === 'object' &&
				options.mode.type === 'testing') ||
			!isPending(state)
		) {
			return undefined;
		}
		return createStreamedStateContract(
			settledState(state),
			(resolved) => ({
				mode:
					options?.mode ??
					resolved?.mode ??
					(configMode as InthProviderMode | undefined),
				overrides:
					resolved?.initialOverrides || options?.overrides
						? { ...resolved?.initialOverrides, ...options?.overrides }
						: undefined,
				projectUrl:
					resolved?.projectUrl ?? configProjectUrl ?? generatedProjectUrl,
				routePrefix: resolved?.routePrefix ?? configRoutePrefix,
				// A first paint given as an option reaches the kernel directly.
				...serverFirstPaintOf(
					options?.firstPaint ? undefined : resolved?.initialFirstPaint
				),
			}),
			{
				onIdentityTokenExpired: options?.onIdentityTokenExpired,
				pkg: '@inth/tanstack-start',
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
		} else if (isPending(state) && !preloadedStreamStates.has(state)) {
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
		__debugPkg: '@inth/tanstack-start',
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
		startsFromHTML(state) &&
		scriptLoader?.serverStart !== false
	);
	const bootData = startsFromHTML(state);
	// What `ConsentBanner` waits for on the server while `state` streams.
	const surfaceStream = streamsSurfaces(state, options)
		? settledState(state as Promise<ConsentState>)
		: undefined;
	return { bootData, providerOptions, serverStart, state, surfaceStream };
};

const AfterPage = ({
	bootData,
	options,
	serverStart,
	state,
}: {
	bootData: boolean;
	options: ReactProviderOptions;
	serverStart: boolean;
	state: ConsentState | Promise<ConsentState>;
}) => (
	<FirstPaintAfterPage
		bootData={bootData}
		options={options}
		serverStart={serverStart}
		startsFromHTML={(resolved) =>
			resolved !== undefined && startsFromHTML(resolved as ConsentState)
		}
		state={state}
	/>
);

/** @internal */
export const EagerRoot = (props: InthProviderProps) => {
	const { bootData, providerOptions, serverStart, state, surfaceStream } =
		useRootOptions(props);
	return (
		<StreamedFirstPaintContext.Provider value={surfaceStream}>
			<ReactProvider options={providerOptions}>
				{props.children}
				<Suspense fallback={null}>
					<AfterPage
						bootData={bootData}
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
	const { bootData, providerOptions, serverStart, state } =
		useRootOptions(props);
	return (
		<DeferredEngineHost
			attach={props.attach}
			committed={props.committed}
			options={providerOptions}
		>
			<AfterPage
				bootData={bootData}
				options={providerOptions}
				serverStart={serverStart}
				state={state}
			/>
		</DeferredEngineHost>
	);
};
