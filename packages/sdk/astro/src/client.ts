/**
 * `@inth/astro/client` — the page-level policies consent client.
 */

import type { ConsentSnapshot, Unsubscribe } from '@inth/sdk/engine';
import type {
	EventDispatcher,
	RuntimeEventDispatcherOptions,
} from '@inth/sdk/events';

import type { AstroConsentClient } from './astro-consent-client.model';
import { getWindow } from './browser/get-window';
import { preloadDialogChunks } from './browser/load-dialog';
import { GLOBAL_KEY } from './browser/page-state.model';
import { readPageNonce } from './browser/read-page-nonce';
import { warmDialogTarget } from './browser/warm-dialog';
import type { ConsentDialogKind } from './ui/register-dialog-adapter';

/** The page's consent client, once the page script has run. */
export const getConsentClient =
	function getConsentClient(): AstroConsentClient | null {
		return getWindow()?.[GLOBAL_KEY] ?? null;
	};

/** The current consent snapshot. */
export const getConsent = function getConsent(): ConsentSnapshot | null {
	return getConsentClient()?.getConsent() ?? null;
};

/** Observe consent changes. */
export const subscribe = function subscribe(
	listener: (snapshot: ConsentSnapshot) => void
): Unsubscribe {
	const client = getConsentClient();
	if (!client) {
		return () => {
			/* not booted */
		};
	}
	return client.subscribe(listener);
};

/** Open a consent dialog (`'preferences'` or `'iab'`). */
export const openDialog = async function openDialog(
	kind: ConsentDialogKind = 'preferences',
	tab?: 'purposes' | 'vendors'
): Promise<void> {
	await getConsentClient()?.openDialog(kind, tab);
};

/**
 * Exercise the visitor's opt-out rights through the policies session, or open
 * the preference dialog when no opt-out right is available.
 */
export const optOut = async function optOut(
	opener?: HTMLElement | null
): Promise<void> {
	await getConsentClient()?.optOut(opener);
};

/** `EVENTS_KEY` in `./boot-client-engine`; a test keeps them equal. */
const EVENTS_KEY = Symbol.for('inth.astro.events');

type WithEvents = AstroConsentClient & {
	[EVENTS_KEY]?: (options: RuntimeEventDispatcherOptions) => EventDispatcher;
};

/** The page's consent-checked event dispatcher. */
export const getEventDispatcher = function getEventDispatcher(
	options: RuntimeEventDispatcherOptions = {}
): EventDispatcher {
	const current = (): EventDispatcher | undefined =>
		(getConsentClient() as WithEvents | null)?.[EVENTS_KEY]?.(options);
	const send = (run: (dispatcher: EventDispatcher) => void): void => {
		const dispatcher = current();
		if (dispatcher) {
			run(dispatcher);
			return;
		}
		const client = getConsentClient();
		if (!client) {
			return;
		}
		void (async () => {
			await client.ready;
			const loaded = current();
			if (loaded) {
				run(loaded);
			}
		})();
	};
	return {
		pageview: (path) => send((dispatcher) => dispatcher.pageview(path)),
		track: (event, properties) =>
			send((dispatcher) => dispatcher.track(event, properties)),
	};
};

/** Download the IAB dialog surface's chunks without mounting it. */
export const preloadDialog = async function preloadDialog(): Promise<void> {
	const client = getConsentClient();
	if (!client) {
		return;
	}
	try {
		const { kind } = warmDialogTarget(client);
		if (kind !== 'iab') {
			return;
		}
		await preloadDialogChunks(client.options.ui, kind, readPageNonce());
	} catch {
		// The open reports its own failure.
	}
};

export type {
	AstroConsentClient,
	AstroConsentSaveInput,
	ConsentAction,
} from './astro-consent-client.model';
export { attachBannerActions } from './browser/attach-banner-actions';
export {
	ACTION_ATTRIBUTE,
	DIALOG_ATTRIBUTE,
	DIALOG_TAB_ATTRIBUTE,
} from './browser/banner-actions.model';
export { startDeferredClient } from './browser/start-deferred-client';
export { activateGatedScripts } from './browser/activate-gated-scripts';
export {
	boot,
	setIABPromptRendererLoaderForTest,
	setSessionSurfacesLoaderForTest,
	syncBannerVisibility,
} from './boot-client-engine';
export { registerIAB } from './register-iab';
export { registerRuntimeModules } from './register-runtime-modules';
export { registerTransport } from './register-transport';
export type { PageIAB } from './register-iab';
export type { ConsentRuntime } from '@inth/sdk/runtime';
export type {
	EventDispatcher,
	EventProperties,
	RuntimeEventDispatcherOptions as GetEventDispatcherOptions,
} from '@inth/sdk/events';
export type { ResolvedVendor, VendorChoice } from '@inth/sdk/engine';
export type { ConsentDialogKind } from './ui/register-dialog-adapter';
export {
	registerDialogAdapter,
	registerDialogSurface,
} from './ui/register-dialog-adapter';
export { registerDialogStyles } from './browser/load-dialog-styles';
// The engine chunk registers one of these with `registerTransport()`.
export {
	hostedTransport,
	manifestTransport,
	testingTransport,
} from './transport-resolvers.model';
export type {
	ConsentDialogAdapter,
	ConsentDialogContext,
	ConsentDialogHandle,
	ConsentDialogSurfaceLoader,
} from './ui/register-dialog-adapter';
