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
import { InthProvider as ReactProvider } from '@inth/react/provider';
import type {
	InthProviderMode,
	InthProviderOptions as ReactProviderOptions,
} from '@inth/react/provider';
import { projectUrl as generatedProjectUrl } from '@inth/sdk/generated';
import { Suspense } from 'react';
import type { ReactNode } from 'react';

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
	state: rawState,
}: {
	options: ReactProviderOptions;
	state: ConsentState | Promise<ConsentState>;
}): ReactNode => {
	if (typeof document !== 'undefined') {
		return <ConsentBootData storedChoice />;
	}
	const state = isPending(rawState)
		? (read(settledState(rawState)) as ConsentState | undefined)
		: rawState;
	const render = renderFor(options, state);
	return (
		<ConsentBootData
			renderId={render.id}
			storedChoice
		/>
	);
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
	const resolvedState = isPending(state)
		? (read(settledState(state)) as ConsentState | undefined)
		: state;

	const mode: InthProviderMode | undefined =
		options?.mode ?? resolvedState?.mode;
	const projectUrl = resolvedState?.projectUrl ?? generatedProjectUrl;
	const mergedOverrides =
		resolvedState?.initialOverrides || options?.overrides
			? { ...resolvedState?.initialOverrides, ...options?.overrides }
			: undefined;

	const providerOptions: ReactProviderOptions = {
		...options,
		__debugPkg: '@inth/tanstack-start',
		clearOnRevocation,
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
