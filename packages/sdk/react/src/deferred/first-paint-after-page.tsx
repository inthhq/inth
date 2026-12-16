'use client';

/**
 * Shared engine-side SSR first-paint components and helpers for React SSR
 * adapters (`@inth/nextjs`, `@inth/tanstack-start`).
 *
 * @packageDocumentation
 * @internal
 */
import type { FirstPaintPayload } from '@inth/sdk/session';
import { isFirstPaintRemoteScriptOpen } from '@inth/sdk/surface-actions/plain-scripts';
import { Suspense } from 'react';
import type { ReactNode } from 'react';

import type { InthProviderOptions as ReactProviderOptions } from '../provider';
import { ConsentBootData } from './consent-boot-data';
import { loadDeferredScriptLoader } from './deferred-registry.model';
import { read } from './server-render';
import {
	importScriptServerStart,
	renderFor,
	renderPlan,
	settledState,
} from './server-render.model';
import type { ScriptServerStartModule } from './server-render.model';

/** Minimal SSR consent state read by {@link FirstPaintAfterPage}. @internal */
export interface FirstPaintAdapterState {
	readonly experiment?: ReactProviderOptions['experiment'];
	readonly initialFirstPaint?: FirstPaintPayload;
	readonly now?: number;
}

const isPromiseLike = <State,>(
	value: State | Promise<State> | undefined
): value is Promise<State> =>
	typeof (value as PromiseLike<unknown> | undefined)?.then === 'function';

/** Reads a synchronously fulfilled value from a state or recorded promise. @internal */
export const readFulfilledState = function readFulfilledState<State>(
	state: State | Promise<State> | undefined
): State | undefined {
	if (!state) {
		return undefined;
	}
	if (!isPromiseLike(state)) {
		return state;
	}
	const recorded = state as Promise<State> & {
		status?: string;
		value?: State;
	};
	if (recorded.status === 'fulfilled') {
		return recorded.value;
	}
	const settled = settledState(state);
	return settled.status === 'fulfilled' ? settled.value : undefined;
};

/** Resolves the compact first-paint payload from options or resolved SSR state. @internal */
export const firstPaintOf = function firstPaintOf(
	optionFirstPaint: ReactProviderOptions['firstPaint'],
	state: FirstPaintAdapterState | undefined
): FirstPaintPayload | undefined {
	if (optionFirstPaint && !('gates' in optionFirstPaint)) {
		return optionFirstPaint;
	}
	return state?.initialFirstPaint;
};

/** Preloads `@inth/sdk/modules/script-loader` ahead of hydration when needed. @internal */
export const preloadScriptLoader = function preloadScriptLoader(): void {
	void (async () => {
		try {
			await loadDeferredScriptLoader();
		} catch {
			// A failed preload is left to the runtime's own loader import.
		}
	})();
};

const loadedScriptServerStart = (): ScriptServerStartModule | undefined => {
	const loaded = importScriptServerStart();
	return loaded.status === 'fulfilled' ? loaded.value : undefined;
};

if (typeof document === 'undefined') {
	importScriptServerStart();
}

const ServerScriptStart = ({
	options,
	startsFromHTML,
	state: rawState,
}: {
	options: ReactProviderOptions;
	startsFromHTML?: (state: FirstPaintAdapterState | undefined) => boolean;
	state: FirstPaintAdapterState | Promise<FirstPaintAdapterState> | undefined;
}): ReactNode => {
	const resolve = (): FirstPaintAdapterState | undefined =>
		isPromiseLike(rawState) ? read(settledState(rawState)) : rawState;
	if (startsFromHTML) {
		const state = resolve();
		if (!startsFromHTML(state)) {
			return null;
		}
		if (typeof document !== 'undefined') {
			return (
				<script
					// oxlint-disable-next-line react/no-danger -- Empty: keeps the server's script.
					dangerouslySetInnerHTML={{ __html: '' }}
					suppressHydrationWarning
					type="text/plain"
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
	}
	if (typeof document !== 'undefined') {
		return (
			<script
				// oxlint-disable-next-line react/no-danger -- Empty: keeps the server's script.
				dangerouslySetInnerHTML={{ __html: '' }}
				suppressHydrationWarning
				type="text/plain"
			/>
		);
	}
	const state = resolve();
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

const CheckedBootData = ({
	chunks,
	options,
	preload,
	serverStart,
	startsFromHTML,
	state: rawState,
}: {
	chunks?: string;
	options: ReactProviderOptions;
	preload?: boolean;
	serverStart: boolean;
	startsFromHTML?: (state: FirstPaintAdapterState | undefined) => boolean;
	state: FirstPaintAdapterState | Promise<FirstPaintAdapterState> | undefined;
}): ReactNode => {
	if (typeof document !== 'undefined') {
		return (
			<ConsentBootData
				chunks={chunks}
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
	const canStart = startsFromHTML ? startsFromHTML(state) : true;
	const startedKeys =
		serverStart && module && canStart
			? renderPlan(module, options, state).started
			: undefined;
	const storedChoiceCheck =
		!canStart || !module
			? undefined
			: module.firstPaintStoredChoiceCheck({
					clearOnRevocation: options.clearOnRevocation,
					consentSource: options.consentSource,
					enabled: options.enabled,
					experiment: state?.experiment ?? options.experiment,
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
	const firstPaint = firstPaintOf(options.firstPaint, state);
	// The scripts the Inth server lists load the engine at once when one of
	// them may run now, as `planFirstPaintRoot` decides: its chunks start
	// with the HTML.
	const remoteNeedsEngine =
		options.remoteScripts === true &&
		(!firstPaint || isFirstPaintRemoteScriptOpen(firstPaint));
	return (
		<ConsentBootData
			chunks={chunks}
			firstPaint={firstPaint}
			preload={preload || remoteNeedsEngine}
			renderId={render.id}
			storedChoice
			storedChoiceCheck={storedChoiceCheck}
		/>
	);
};

/**
 * Emits `<ConsentBootData>` and `<ServerScriptStart>` after page children so
 * server HTML carries the boot payload and server-started script snippet.
 *
 * @internal
 */
export const FirstPaintAfterPage = ({
	bootData,
	chunks,
	options,
	preload,
	serverStart,
	startsFromHTML,
	state,
}: {
	bootData: boolean;
	chunks?: string;
	options: ReactProviderOptions;
	preload?: boolean;
	serverStart: boolean;
	startsFromHTML?: (state: FirstPaintAdapterState | undefined) => boolean;
	state: FirstPaintAdapterState | Promise<FirstPaintAdapterState> | undefined;
}): ReactNode => (
	<>
		{bootData ? (
			<CheckedBootData
				chunks={chunks}
				options={options}
				preload={preload}
				serverStart={serverStart}
				startsFromHTML={startsFromHTML}
				state={state}
			/>
		) : null}
		{serverStart ? (
			<Suspense fallback={null}>
				<ServerScriptStart
					options={options}
					startsFromHTML={startsFromHTML}
					state={state}
				/>
			</Suspense>
		) : null}
	</>
);
