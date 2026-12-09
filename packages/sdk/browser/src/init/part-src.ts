/**
 * Where companion script-tag files loaded next to `inth.js` / `inth.hosted.js`
 * live (`inth.engine.js`, `inth.session.js`, `inth.manifests.js`, `inth.agent.js`).
 *
 * @packageDocumentation
 * @internal
 */

import { version } from '../version';

/** A companion file loaded next to the script tag. */
export type InitFile =
	| 'agent'
	| 'card'
	| 'drawer'
	| 'engine'
	| 'manifests'
	| 'pill'
	| 'session'
	| 'strip';

const BACKEND_SRC_GLOBALS: Record<InitFile, string> = {
	agent: '__inthAgentSrc',
	card: '__inthCardSrc',
	drawer: '__inthDrawerSrc',
	engine: '__inthEngineSrc',
	manifests: '__inthManifestsSrc',
	pill: '__inthPillSrc',
	session: '__inthSessionSrc',
	strip: '__inthStripSrc',
};

/**
 * The URL of `file`: the backend's global, the script tag's `data-<file>-src`,
 * or `inth.<file>.js` at this version next to `besides`.
 *
 * @internal
 */
export const partSrc = function partSrc(
	file: InitFile,
	tag: Element | null | undefined,
	besides: string | null | undefined
): string | null {
	const configured =
		(window as unknown as Record<string, unknown>)[BACKEND_SRC_GLOBALS[file]] ??
		tag?.getAttribute(`data-${file}-src`);
	if (typeof configured === 'string' && configured) {
		return configured;
	}
	return besides
		? new URL(`inth.${file}.js?v=${version}`, new URL(besides, location.href))
				.href
		: null;
};

/** The query parameter a retry adds to a file's URL. */
export const RETRY_PARAM = 'inth-retry';

/**
 * The URL for the `attempt`th try at loading `src`: `src` itself first,
 * then with `inth-retry=<attempt>`.
 *
 * @internal
 */
export const retrySrc = function retrySrc(
	src: string,
	attempt: number
): string {
	if (attempt < 1) {
		return src;
	}
	const url = new URL(src, location.href);
	url.searchParams.set(RETRY_PARAM, String(attempt));
	return url.href;
};
