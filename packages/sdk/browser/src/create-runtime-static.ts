/**
 * The page runtime for script-tag builds, with every module imported
 * statically. Replaces `create-runtime.ts` in IIFE builds (see `rslib.config.ts`).
 */
import { watchRevocationReload } from '@inth/sdk-core';
import { createClearOnRevocation } from '@inth/sdk-core/modules/clear-on-revocation';
import { createIframeBlocker } from '@inth/sdk-core/modules/iframe-blocker';
import { createNetworkBlocker } from '@inth/sdk-core/modules/network-blocker';
import { createScriptLoader } from '@inth/sdk-core/modules/script-loader';
import { createWindowDebug } from '@inth/sdk-core/modules/window-debug';
import type {
	ConsentRuntime,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
} from '@inth/sdk-core/runtime';
import { connectConsentSource } from '@inth/sdk-core/runtime/controls';
import { mountRuntimeIAB } from '@inth/sdk-core/runtime/on-demand';
import { createSessionRuntimeWith } from '@inth/sdk-core/runtime/session';

import { loadManifestsFile } from './init/manifests-import';

/**
 * Creates the page's policies session runtime with every module mounted statically.
 *
 * @internal
 */
export const createBrowserRuntime = function createBrowserRuntime(
	options: ConsentRuntimeOptions,
	client: Pick<ConsentRuntimeOptions, 'contract' | 'projectUrl'> = {},
	// On-demand modules a build adds, such as the script tag's consent tools.
	extra?: Pick<ConsentRuntimeModules, 'mountAgent'>
): ConsentRuntime {
	const runtimeOptions: ConsentRuntimeOptions = {
		...options,
		contract: client.contract ?? options.contract,
		projectUrl: client.projectUrl ?? options.projectUrl,
		remoteScripts: options.remoteScripts ?? true,
	};
	return createSessionRuntimeWith(runtimeOptions, {
		connectConsentSource,
		createClearOnRevocation,
		createIframeBlocker,
		createNetworkBlocker,
		createScriptLoader,
		createWindowDebug,
		loadManifestRuntime: () => loadManifestsFile(runtimeOptions.nonce),
		mountAgent: extra?.mountAgent,
		mountIAB: mountRuntimeIAB,
		watchRevocationReload,
	});
};
