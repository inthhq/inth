/**
 * The marker a provider renders into `<svelte:head>` to name the on-demand
 * runtime chunk its page starts with.
 *
 * The provider loads the script loader and the network blocker on demand,
 * as one chunk, so a page without scripts or blocker rules never downloads
 * them. A page with either would fetch the chunk only once the runtime
 * starts, one round trip after the app's own JavaScript. `inthHandle` reads this marker
 * during the server render (and the prerender) and adds
 * `<link rel="modulepreload">` tags, so the browser fetches the chunk
 * alongside the app's code.
 *
 * The marker is `<meta name="inth-modulepreload" content="…">`, rendered
 * the same on the server and in the browser, so hydration keeps it. The
 * links go at the end of `<head>`, outside what Svelte hydrates.
 */

import type { PreloadChunkName } from './kit/module-preload.model';

/** Options that decide which on-demand chunks a runtime mounts on start. */
interface ModulePreloadOptions {
	enabled?: boolean;
	networkBlocker?: unknown;
	nonce?: string;
	remoteScripts?: boolean;
	scripts?: readonly unknown[];
}

/**
 * The marker's `content` for a provider's options: the chunk names and an
 * optional `nonce=…`, or `''` when its page starts with no on-demand chunk.
 *
 * Mirrors the runtime's own rule: the script loader mounts whenever
 * `scripts` is non-empty or `remoteScripts` is on, the network blocker only while consent
 * management is enabled. Either one loads the shared chunk. The SvelteKit
 * `InthProvider` adds its engine for a visitor the engine must serve at once.
 *
 * @param extra - `engine: true` to preload the SvelteKit `InthProvider`'s engine.
 * @internal
 */
export const modulePreloadMarker = function modulePreloadMarker(
	options: ModulePreloadOptions,
	extra: { engine?: boolean } = {}
): string {
	const hasScripts =
		Boolean(options.scripts && options.scripts.length > 0) ||
		options.remoteScripts === true;
	const hasBlocker =
		options.enabled !== false && Boolean(options.networkBlocker);
	const chunks: PreloadChunkName[] = [];
	if (extra.engine) {
		chunks.push('engine');
	}
	if (hasScripts || hasBlocker) {
		chunks.push('loader-and-blocker');
	}
	if (chunks.length === 0) {
		return '';
	}
	const names = chunks.join(' ');
	return options.nonce ? `${names} nonce=${options.nonce}` : names;
};
