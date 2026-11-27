'use client';

import userConfig from '@inth/nextjs/user-config';
import { rootNeedsEngine } from '@inth/react/deferred';
import type { DeferredCommitted, DeferredEngine } from '@inth/react/deferred';
import {
	ConsentBootData,
	DeferredEngineHost,
	importScriptServerStart,
	read,
	renderFor,
	renderPlan,
	settledState,
} from '@inth/react/deferred/engine';
import type { ScriptServerStartModule } from '@inth/react/deferred/engine';
import { InthProvider as ReactProvider } from '@inth/react/provider';
import type {
	InthProviderMode,
	InthProviderOptions as ReactProviderOptions,
} from '@inth/react/provider';
import type { FirstPaintPayload } from '@inth/sdk/session';
import { Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import type { ConsentConfig } from './config';
import { readProjectUrlFromEnv } from './config';
import type {
	ConsentClientOptions,
	ConsentState,
} from './consent-client-options.model';
import {
	createStreamedStateContract,
	firstPaintStoredChoiceCheck,
	shouldPreloadScriptLoader,
} from './first-paint-root.model';
import { mergeOptions } from './inth-provider-options.model';
import type { InthProviderProps } from './inth-provider-options.model';
import { NEXT_CHUNKS } from './next-chunks';

export {
	ConsentBanner,
	ConsentDialog,
	OptOutConfirmation,
	preloadServerContainer,
} from '@inth/react/deferred/engine';

declare const process: { env: { NODE_ENV?: string } };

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

const readFulfilled = (
	state: ConsentState | Promise<ConsentState> | undefined
): ConsentState | undefined => {
	if (!state) {
		return undefined;
	}
	if (!isPromiseLike(state)) {
		return state;
	}
	const recorded = state as Promise<ConsentState> & {
		status?: string;
		value?: ConsentState;
	};
	if (recorded.status === 'fulfilled') {
		return recorded.value;
	}
	const settled = settledState(state);
	return settled.status === 'fulfilled' ? settled.value : undefined;
};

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

const assertNoRemovedProps = function assertNoRemovedProps(
	options: ConsentClientOptions['options']
): void {
	const raw = (options ?? {}) as Record<string, unknown>;
	if (raw.userConsent !== undefined) {
		throw new Error(
			'@inth/nextjs: `userConsent` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
		);
	}
	if (raw.prefetch !== undefined) {
		throw new Error(
			'@inth/nextjs: `prefetch` has been removed. The policies session reads `/v1/consent/init` directly, or use `resolveFirstPaint()` / `firstPaintForRequest()` from "@inth/sdk/session" for server first paint.'
		);
	}
};

const firstPaintOf = (
	optionFirstPaint: ReactProviderOptions['firstPaint'],
	state: ConsentState | undefined
): FirstPaintPayload | undefined => {
	if (optionFirstPaint && !('gates' in optionFirstPaint)) {
		return optionFirstPaint;
	}
	return state?.initialFirstPaint;
};

const loadedScriptServerStart = (): ScriptServerStartModule | undefined => {
	const loaded = importScriptServerStart();
	return loaded.status === 'fulfilled' ? loaded.value : undefined;
};

/**
 * Starts the scripts whose first-paint gate is open from the server HTML.
 */
const ServerScriptStart = ({
	options,
	state: rawState,
}: {
	options: ReactProviderOptions;
	state: ConsentState | Promise<ConsentState> | undefined;
}): ReactNode => {
	if (typeof document !== 'undefined') {
		return (
			<script
				// oxlint-disable-next-line react/no-danger -- Empty: keeps the server's script.
				dangerouslySetInnerHTML={{ __html: '' }}
				suppressHydrationWarning
			/>
		);
	}
	const state = isPromiseLike(rawState)
		? read(settledState(rawState))
		: rawState;
	const module = read(importScriptServerStart());
	const code = module ? renderPlan(module, options, state).code : undefined;
	return (
		<script
			// oxlint-disable-next-line react/no-danger -- Inth's own code; serverScriptStart escapes `<` in every value.
			dangerouslySetInnerHTML={{ __html: code ?? '' }}
			nonce={options.nonce}
			suppressHydrationWarning
		/>
	);
};

if (typeof document === 'undefined') {
	importScriptServerStart();
}

const CheckedBootData = ({
	options,
	serverStart,
	state: rawState,
}: {
	options: ReactProviderOptions;
	serverStart: boolean;
	state: ConsentState | Promise<ConsentState> | undefined;
}): ReactNode => {
	const preload = rootNeedsEngine({
		clearOnRevocation: options.clearOnRevocation,
		networkBlocker: options.networkBlocker,
		options,
	});
	if (typeof document !== 'undefined') {
		return (
			<ConsentBootData
				chunks={NEXT_CHUNKS}
				preload={preload}
				storedChoice
			/>
		);
	}
	const state = isPromiseLike(rawState)
		? read(settledState(rawState))
		: rawState;
	const render = renderFor(options, state);
	const module = loadedScriptServerStart();
	const startedKeys =
		serverStart && module
			? renderPlan(module, options, state).started
			: undefined;
	const storedChoiceCheck =
		serverStart && !module
			? undefined
			: firstPaintStoredChoiceCheck({
					clearOnRevocation: options.clearOnRevocation,
					consentSource: options.consentSource,
					enabled: options.enabled,
					experiment: options.experiment,
					firstPaint: firstPaintOf(options.firstPaint, state),
					networkBlocker: options.networkBlocker,
					now: state?.now,
					persistence: options.persistence,
					renderId: render.id,
					scriptLoader: options.scriptLoader,
					scripts: options.scripts,
					startedKeys,
					storageConfig: options.storageConfig,
				});
	return (
		<ConsentBootData
			chunks={NEXT_CHUNKS}
			preload={preload}
			renderId={render.id}
			storedChoice
			storedChoiceCheck={storedChoiceCheck}
		/>
	);
};

const preloadedStreamStates = new WeakSet<Promise<ConsentState>>();

const preloadScriptLoader = (): void => {
	void (async () => {
		try {
			await import('@inth/sdk/modules/script-loader');
		} catch {
			// A failed preload is left to the runtime's own loader import.
		}
	})();
};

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
	} = {
		...config,
		...props,
		options: mergeOptions(config?.options, props.options),
	};
	assertNoRemovedProps(options);

	const pending = isPromiseLike(state);
	const initialFulfilled = readFulfilled(state);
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
		firstPaint: options?.firstPaint ?? resolvedState?.initialFirstPaint,
		mode,
		networkBlocker,
		overrides: mergedOverrides,
		persistence,
		projectUrl,
		scriptLoader,
		scripts,
		user: options?.user ?? resolvedState?.initialUser,
	};
	const serverStart = Boolean(
		scripts?.length &&
		state !== undefined &&
		scriptLoader?.serverStart !== false
	);
	return { children, providerOptions, serverStart, state };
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
	<>
		{state === undefined ? null : (
			<CheckedBootData
				options={options}
				serverStart={serverStart}
				state={state}
			/>
		)}
		{serverStart ? (
			<Suspense fallback={null}>
				<ServerScriptStart
					options={options}
					state={state}
				/>
			</Suspense>
		) : null}
	</>
);

/** @internal */
export const EagerRoot = (props: InthProviderProps) => {
	const { children, providerOptions, serverStart, state } =
		useRootOptions(props);
	return (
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
