/**
 * The page runtime for ES module entries: always builds a policies session
 * kernel without pulling in the legacy contract-1 kernel or persistence writer.
 */
import { watchRevocationReload } from '@inth/sdk-core';
import { createIframeBlocker } from '@inth/sdk-core/modules/iframe-blocker';
import { createWindowDebug } from '@inth/sdk-core/modules/window-debug';
import type {
	ConsentRuntime,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
} from '@inth/sdk-core/runtime';
import {
	mountRuntimeIAB,
	onDemandRuntimeModules,
} from '@inth/sdk-core/runtime/on-demand';
import { createSessionRuntimeWith } from '@inth/sdk-core/runtime/session';

/**
 * Creates the page's policies session runtime.
 *
 * @returns The runtime, not started.
 */
export const createBrowserRuntime = function createBrowserRuntime(
	options: ConsentRuntimeOptions,
	client: Pick<ConsentRuntimeOptions, 'contract' | 'projectUrl'> = {},
	// On-demand modules a build adds, such as the script tag's consent tools or IAB mounter.
	extra?: Pick<ConsentRuntimeModules, 'mountAgent' | 'mountIAB'>
): ConsentRuntime {
	const runtimeOptions: ConsentRuntimeOptions = {
		...options,
		contract: client.contract ?? options.contract,
		projectUrl: client.projectUrl ?? options.projectUrl,
	};
	return createSessionRuntimeWith(runtimeOptions, {
		...onDemandRuntimeModules,
		createIframeBlocker,
		createWindowDebug,
		mountAgent: extra?.mountAgent ?? onDemandRuntimeModules.mountAgent,
		mountIAB: extra?.mountIAB ?? mountRuntimeIAB,
		watchRevocationReload,
	});
};
