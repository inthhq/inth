import { watchRevocationReload } from '@inth/sdk/engine';
import { createIframeBlocker } from '@inth/sdk/modules/iframe-blocker';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import {
	clearOnRevocationOnDemand,
	mountAgentOnDemand,
} from '@inth/sdk/runtime/on-demand-factories';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';

/**
 * Stands in for a module the engine module did not register.
 *
 * @param option - The option that needs the module.
 * @throws {Error} Always.
 */
export const notRegistered = function notRegistered(option: string): never {
	throw new Error(
		`@inth/astro: \`${option}\` needs the module the integration's engine module registers.`
	);
};

/**
 * The runtime modules the page mounts via `createSessionRuntimeWith`.
 * Data clearing loads on demand; the iframe blocker and window debug load
 * with the engine. The engine module (`virtual:inth/engine`) registers the
 * script loader, the network blocker and a `consentSource` connection when
 * configured, and the IAB mount through {@link registerIAB} when `iab` is set.
 */
let pageRuntimeModules: SessionRuntimeModules = {
	connectConsentSource: () => notRegistered('consentSource'),
	createClearOnRevocation: clearOnRevocationOnDemand,
	createIframeBlocker,
	createNetworkBlocker: ({ hold }) => {
		hold?.block();
		return notRegistered('networkBlocker');
	},
	createScriptLoader: () => notRegistered('scripts'),
	createWindowDebug,
	// Its own chunk, which only a page with `remoteScripts` downloads.
	loadManifestRuntime: () => import('@inth/sdk/manifest-runtime'),
	// Loads the consent tools only for a page whose options set `agent`.
	mountAgent: mountAgentOnDemand,
	watchRevocationReload,
};

/**
 * Mount these module factories. Call before `boot()`.
 *
 * @param modules - The module factories to mount.
 * @internal
 */
export const registerRuntimeModules = function registerRuntimeModules(
	modules: Partial<SessionRuntimeModules>
): void {
	pageRuntimeModules = { ...pageRuntimeModules, ...modules };
};

/**
 * The module factories the page mounts: the defaults with every
 * registered module over them.
 *
 * @internal
 */
export const registeredRuntimeModules =
	function registeredRuntimeModules(): SessionRuntimeModules {
		return pageRuntimeModules;
	};
