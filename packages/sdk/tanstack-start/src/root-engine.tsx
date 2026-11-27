'use client';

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
import { projectUrl as generatedProjectUrl } from '@inth/sdk/generated';
import type { FirstPaintPayload } from '@inth/sdk/session';
import { Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import {
	createStreamedStateContract,
	firstPaintStoredChoiceCheck,
	shouldPreloadScriptLoader,
} from './first-paint-root.model';
import { isPending, startsFromHTML } from './inth-provider-options.model';
import type { InthProviderProps } from './inth-provider-options.model';
import type { ConsentState } from './server';

export {
	ConsentBanner,
	ConsentDialog,
	OptOutConfirmation,
	preloadServerContainer,
} from '@inth/react/deferred/engine';

const assertNoRemovedProps = function assertNoRemovedProps(
	options: InthProviderProps['options']
): void {
	const raw = (options ?? {}) as Record<string, unknown>;
	if (raw.userConsent !== undefined) {
		throw new Error(
			'@inth/tanstack-start: `userConsent` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
		);
	}
	if (raw.prefetch !== undefined) {
		throw new Error(
			'@inth/tanstack-start: `prefetch` has been removed. The policies session reads `/v1/consent/init` directly, or use `resolveFirstPaint()` / `firstPaintForRequest()` from "@inth/sdk/session" for server first paint.'
		);
	}
};

const readFulfilled = (
	state: ConsentState | Promise<ConsentState>
): ConsentState | undefined => {
	if (!isPending(state)) {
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

const ServerScriptStart = ({
	options,
	state: rawState,
}: {
	options: ReactProviderOptions;
	state: ConsentState | Promise<ConsentState>;
}): ReactNode => {
	const state = isPending(rawState)
		? (read(settledState(rawState)) as ConsentState | undefined)
		: rawState;
	if (!startsFromHTML(state)) {
		return null;
	}
	if (typeof document !== 'undefined') {
		return (
			<script
				// oxlint-disable-next-line react/no-danger -- Empty: keeps the server's script.
				dangerouslySetInnerHTML={{ __html: '' }}
				suppressHydrationWarning
			/>
		);
	}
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
	state: ConsentState | Promise<ConsentState>;
}): ReactNode => {
	if (typeof document !== 'undefined') {
		return <ConsentBootData storedChoice />;
	}
	const state = isPending(rawState)
		? (read(settledState(rawState)) as ConsentState | undefined)
		: rawState;
	const render = renderFor(options, state);
	const module = loadedScriptServerStart();
	const startedKeys =
		serverStart && module && startsFromHTML(state)
			? renderPlan(module, options, state).started
			: undefined;
	const storedChoiceCheck =
		!startsFromHTML(state) || (serverStart && !module)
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

// oxlint-disable-next-line complexity -- Merges loader state and props into ReactProviderOptions.
const useRootOptions = function useRootOptions({
	state,
	scripts,
	scriptLoader,
	clearOnRevocation,
	networkBlocker,
	persistence,
	options,
}: InthProviderProps) {
	assertNoRemovedProps(options);
	const pending = isPending(state);
	const initialFulfilled = readFulfilled(state);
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
		options?.mode ?? resolvedState?.mode;
	const projectUrl = resolvedState?.projectUrl ?? generatedProjectUrl;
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
				mode: options?.mode ?? resolved?.mode,
				overrides:
					resolved?.initialOverrides || options?.overrides
						? { ...resolved?.initialOverrides, ...options?.overrides }
						: undefined,
				projectUrl: resolved?.projectUrl ?? generatedProjectUrl,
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
		startsFromHTML(state) &&
		scriptLoader?.serverStart !== false
	);
	const bootData = startsFromHTML(state);
	return { bootData, providerOptions, serverStart, state };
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
	<>
		{bootData ? (
			<CheckedBootData
				options={options}
				serverStart={serverStart}
				state={state}
			/>
		) : null}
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
	const { bootData, providerOptions, serverStart, state } =
		useRootOptions(props);
	return (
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
