/**
 * On-demand loaders for `inth.engine.js` and the per-container first-layer
 * style packs (`inth.card.js`, `inth.strip.js`, `inth.pill.js`, `inth.drawer.js`).
 *
 * When `project-gateway` serves `/inth.js`, it prepends the active container's
 * pack directly into the response so `readPublishedContainer` returns it
 * synchronously with zero extra network request. Static hosts fall back to
 * loading `inth.<part>.js?v=<version>` beside `inth.js`.
 *
 * @packageDocumentation
 * @internal
 */

import type { createHostedGlobal } from '../create-hosted-global';
import { appendPartScript } from '../init/part-file';
import { partIntegrity } from '../init/part-integrity';
import { partSrc, retrySrc } from '../init/part-src';
import type { InitFile } from '../init/part-src';
import { version as packageVersion } from '../version';

/** Global `inth.engine.js` publishes its {@link HostedEngineFile} on. */
export const HOSTED_ENGINE_KEY = '__inthHostedEngine';

/** Global per-container packs publish their {@link ThinContainerAsset} map on. */
export const CONTAINER_KEY = '__inthContainer';

export type ThinContainerType = 'card' | 'banner' | 'pill' | 'drawer';

/** What one per-container pack (`inth.card.js`, `inth.strip.js`, etc.) publishes. @internal */
export interface ThinContainerAsset {
	readonly classes: Record<string, string>;
	readonly css: string;
	readonly version: string;
}

/** What `inth.engine.js` publishes. @internal */
export interface HostedEngineFile {
	readonly createHostedGlobal: typeof createHostedGlobal;
	readonly version: string;
}

type Globals = Record<string, unknown>;

const CONTAINER_PART_FILE: Record<ThinContainerType, InitFile> = {
	banner: 'strip',
	card: 'card',
	drawer: 'drawer',
	pill: 'pill',
};

const published = (ver: string): HostedEngineFile | undefined => {
	const file = (window as unknown as Globals)[HOSTED_ENGINE_KEY] as
		| HostedEngineFile
		| undefined;
	return file?.version === ver && typeof file.createHostedGlobal === 'function'
		? file
		: undefined;
};

/**
 * Synchronously read a container pack already prepended by `project-gateway`
 * (or previously loaded) onto `window.__inthContainer[type]`.
 *
 * @internal
 */
export const readPublishedContainer = function readPublishedContainer(
	type: ThinContainerType
): ThinContainerAsset | undefined {
	if (typeof window === 'undefined') {
		return undefined;
	}
	const registry = (window as unknown as Globals)[CONTAINER_KEY] as
		| Partial<Record<ThinContainerType, ThinContainerAsset>>
		| undefined;
	const entry = registry?.[type];
	return entry?.version === packageVersion && typeof entry.css === 'string'
		? entry
		: undefined;
};

let pending: Promise<HostedEngineFile> | undefined;
let failures = 0;

/**
 * Load `inth.engine.js` once, retrying failed loads with a fresh query param.
 *
 * @internal
 */
export const loadEngineFile = function loadEngineFile(
	own: HTMLScriptElement | null,
	nonce: string | undefined
): Promise<HostedEngineFile> {
	const ready = published(packageVersion);
	if (ready) {
		return Promise.resolve(ready);
	}
	const src = partSrc('engine', own, own?.src);
	if (!src) {
		return Promise.reject(
			new Error('@inth/sdk: no URL for inth.engine.js is known.')
		);
	}
	const load = async (): Promise<HostedEngineFile> => {
		const element = await appendPartScript(
			retrySrc(src, failures),
			nonce,
			partIntegrity('engine')
		);
		element?.remove();
		pending = undefined;
		const file = published(packageVersion);
		if (file) {
			return file;
		}
		failures += 1;
		throw new Error(
			`@inth/sdk: ${src} did not load, or is from another release.`
		);
	};
	pending ??= load();
	return pending;
};

const pendingContainers = new Map<
	ThinContainerType,
	Promise<ThinContainerAsset | undefined>
>();

/**
 * Load `inth.<card|strip|pill|drawer>.js` beside `inth.js` when it was not
 * already prepended by `project-gateway`.
 *
 * @internal
 */
export const loadContainerFile = function loadContainerFile(
	type: ThinContainerType,
	own: HTMLScriptElement | null,
	nonce: string | undefined
): Promise<ThinContainerAsset | undefined> {
	const ready = readPublishedContainer(type);
	if (ready) {
		return Promise.resolve(ready);
	}
	const partFile = CONTAINER_PART_FILE[type];
	const src = partSrc(partFile, own, own?.src);
	if (!src) {
		return Promise.resolve(undefined);
	}
	const inflight = pendingContainers.get(type);
	if (inflight) {
		return inflight;
	}
	const load = async (): Promise<ThinContainerAsset | undefined> => {
		const element = await appendPartScript(src, nonce, partIntegrity(partFile));
		element?.remove();
		pendingContainers.delete(type);
		return readPublishedContainer(type);
	};
	const promise = load();
	pendingContainers.set(type, promise);
	return promise;
};

const preloadedUrls = new Set<string>();

/**
 * Hint the browser to preload `inth.session.js` in parallel with `inth.engine.js`
 * (used when the visitor hovers or clicks Customize / `openDialog`).
 *
 * @internal
 */
export const preloadSessionFile = function preloadSessionFile(
	own: HTMLScriptElement | null
): void {
	if (typeof document === 'undefined') {
		return;
	}
	const src = partSrc('session', own, own?.src);
	if (!src || preloadedUrls.has(src)) {
		return;
	}
	preloadedUrls.add(src);
	const link = document.createElement('link');
	link.rel = 'preload';
	link.as = 'script';
	link.href = src;
	const integrity = partIntegrity('session');
	if (integrity) {
		link.integrity = integrity;
		link.crossOrigin = 'anonymous';
	}
	document.head.append(link);
};
