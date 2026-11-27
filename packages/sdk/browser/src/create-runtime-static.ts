/**
 * The page runtime for the script-tag builds, with every module imported
 * statically. Replaces `create-runtime.ts` there (see `rslib.config.ts`).
 *
 * `createConsentRuntime` from `@inth/sdk/runtime` loads the network
 * blocker and data clearing through `import()`. In one file both modules are
 * bundled anyway, so that only adds the on-demand wrapper and mounts them a
 * tick late. This mounts them as it mounts the rest.
 */
import { CONTRACT_TWO_BUILD, watchRevocationReload } from '@inth/sdk-core';
import { createClearOnRevocation } from '@inth/sdk-core/modules/clear-on-revocation';
import { createIframeBlocker } from '@inth/sdk-core/modules/iframe-blocker';
import { createNetworkBlocker } from '@inth/sdk-core/modules/network-blocker';
import { createPersistence } from '@inth/sdk-core/modules/persistence';
import { createScriptLoader } from '@inth/sdk-core/modules/script-loader';
import { createWindowDebug } from '@inth/sdk-core/modules/window-debug';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
} from '@inth/sdk-core/runtime';
import { connectConsentSource } from '@inth/sdk-core/runtime/controls';
import {
	createConsentRuntimeWith,
	mountRuntimeIAB,
} from '@inth/sdk-core/runtime/on-demand';

/**
 * Creates the page runtime with every module mounted statically.
 *
 * @internal
 */
export const createBrowserRuntime = function createBrowserRuntime(
	options: ConsentRuntimeOptions,
	client: Pick<ConsentRuntimeOptions, 'contract' | 'projectUrl'> = {}
): ConsentRuntime {
	const runtimeOptions =
		CONTRACT_TWO_BUILD && client.contract
			? { ...options, contract: client.contract, projectUrl: client.projectUrl }
			: options;
	return createConsentRuntimeWith(runtimeOptions, {
		connectConsentSource,
		createClearOnRevocation,
		createIframeBlocker,
		createNetworkBlocker,
		createPersistence,
		createScriptLoader,
		createWindowDebug,
		mountIAB: mountRuntimeIAB,
		watchRevocationReload,
	});
};
