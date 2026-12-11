/**
 * Loading a script-tag file that publishes what it holds on a window key,
 * such as `inth.manifests.js`, and checking it came from the same release.
 *
 * @packageDocumentation
 * @internal
 */

import { version } from '../version';

/** What every such file publishes next to its code. */
export interface PartFile {
	/** The package version the file was built from. */
	version: string;
}

const published = <File extends PartFile>(key: string): File | undefined => {
	const file = (window as unknown as Record<string, File | undefined>)[key];
	// A file from another release may not match this bundle.
	return file?.version === version ? file : undefined;
};

/**
 * How long a part file may take to load before it counts as failed. The
 * same wait the init script gives the consent engine (`ENGINE_TIMEOUT_MS`):
 * a request that hangs must not leave the caller waiting forever.
 */
export const PART_LOAD_TIMEOUT_MS = 10_000;

/**
 * Add a `<script src>` to the page and settle once it loads, fails, or
 * takes longer than {@link PART_LOAD_TIMEOUT_MS}.
 *
 * @returns The element once it loaded, or `null` when it failed or timed
 * out. A failed element is removed, so a retry adds a fresh one.
 * @internal
 */
export const appendPartScript = function appendPartScript(
	src: string,
	nonce?: string,
	integrity?: string
): Promise<HTMLScriptElement | null> {
	// oxlint-disable-next-line promise/avoid-new -- Settled by the script element.
	return new Promise((resolve) => {
		const element = document.createElement('script');
		element.src = src;
		if (integrity) {
			element.integrity = integrity;
			element.crossOrigin = 'anonymous';
		}
		if (nonce) {
			element.nonce = nonce;
		}
		const listening = new AbortController();
		const finish = (loaded: boolean): void => {
			if (listening.signal.aborted) {
				return;
			}
			listening.abort();
			if (!loaded) {
				element.remove();
			}
			resolve(loaded ? element : null);
		};
		const timer = setTimeout(() => finish(false), PART_LOAD_TIMEOUT_MS);
		const { signal } = listening;
		signal.addEventListener('abort', () => clearTimeout(timer));
		element.addEventListener('load', () => finish(true), { signal });
		element.addEventListener('error', () => finish(false), { signal });
		document.head.append(element);
	});
};

const loads = new Map<string, Promise<PartFile | undefined>>();

/**
 * Load the file at `src`, once per URL, unless a file from this release
 * has published on `key` already.
 *
 * @returns What the file published, or `undefined` when it failed to load
 * in time, did not publish, or came from another release. A failed load is
 * tried again on the next call.
 * @internal
 */
export const loadPartFile = function loadPartFile<File extends PartFile>(
	key: string,
	src: string,
	nonce?: string,
	integrity?: string
): Promise<File | undefined> {
	const ready = published<File>(key);
	if (ready) {
		return Promise.resolve(ready);
	}
	let pending = loads.get(src);
	if (!pending) {
		const load = async (): Promise<PartFile | undefined> => {
			await appendPartScript(src, nonce, integrity);
			const file = published(key);
			if (!file) {
				loads.delete(src);
			}
			return file;
		};
		pending = load();
		loads.set(src, pending);
	}
	return pending as Promise<File | undefined>;
};
