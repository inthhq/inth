/**
 * The page runtime for the ESM entries.
 *
 * The script loader, network blocker, data clearing and a `consentSource`
 * connection load on demand, each only when configured, so a page without
 * them never downloads them. The host's bundler names their chunks, so a
 * page that configures `scripts` and wants the loader in its first load
 * preloads that chunk itself.
 *
 * The script-tag builds swap this module for `create-runtime-static.ts`
 * (see `rslib.config.ts`): one file has nowhere to load a chunk from, and
 * inlined `import()`s only add bytes.
 */
import { watchRevocationReload } from '@inth/sdk-core';
import { createIframeBlocker } from '@inth/sdk-core/modules/iframe-blocker';
import { createPersistence } from '@inth/sdk-core/modules/persistence';
import { createWindowDebug } from '@inth/sdk-core/modules/window-debug';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
} from '@inth/sdk-core/runtime';
import {
	createConsentRuntimeWith,
	mountRuntimeIAB,
	onDemandRuntimeModules,
} from '@inth/sdk-core/runtime/on-demand';

/**
 * Creates the page's consent runtime.
 *
 * @param client - The client's contract and project URL when running
 * contract 2 (`contract: policyPacks()` or `data-contract="policies"`).
 * @returns The runtime, not started.
 */
export const createBrowserRuntime = function createBrowserRuntime(
	options: ConsentRuntimeOptions,
	client: Pick<ConsentRuntimeOptions, 'contract' | 'projectUrl'> = {}
): ConsentRuntime {
	const runtimeOptions = client.contract
		? { ...options, contract: client.contract, projectUrl: client.projectUrl }
		: options;
	return createConsentRuntimeWith(runtimeOptions, {
		...onDemandRuntimeModules,
		createIframeBlocker,
		createPersistence,
		createWindowDebug,
		mountIAB: mountRuntimeIAB,
		watchRevocationReload,
	});
};
