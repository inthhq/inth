// A promise chain, not an async function.
/* oxlint-disable promise/prefer-await-to-then */
/**
 * `inth.session.js`, the policies session stock UI loaded on demand by
 * `inth.js` and `inth.hosted.js` so returning visitors who need no UI never
 * download it. Retries use a fresh query parameter (`retrySrc`).
 *
 * @packageDocumentation
 * @internal
 */

import { partSrc, retrySrc } from '../init/part-src';
import { version as packageVersion } from '../version';
import type { SessionUILoader } from './mount-client-session-ui';
import type { mountSessionUI } from './session-ui';

/** Global `inth.session.js` publishes its {@link SessionUIFile} on. */
export const SESSION_UI_KEY = '__inthSessionUI';

/** What `inth.session.js` publishes. @internal */
export interface SessionUIFile {
	mountSessionUI: typeof mountSessionUI;
	/** The package version the file was built from. */
	version: string;
}

type Globals = Record<string, unknown>;

const published = (version: string): SessionUIFile | undefined => {
	const file = (window as unknown as Globals)[SESSION_UI_KEY] as
		| SessionUIFile
		| undefined;
	return file?.version === version && typeof file.mountSessionUI === 'function'
		? file
		: undefined;
};

let pending: Promise<SessionUIFile> | undefined;
/** Failed loads so far: each retry asks for a URL of its own. */
let failures = 0;

/**
 * Load `inth.session.js` from `src`, once.
 *
 * @internal
 */
export const loadSessionFile = function loadSessionFile(params: {
	src: string;
	nonce: string | undefined;
	version: string;
}): Promise<SessionUIFile> {
	const ready = published(params.version);
	if (ready) {
		return Promise.resolve(ready);
	}
	// oxlint-disable-next-line promise/avoid-new -- Settled by the script element.
	pending ??= new Promise<SessionUIFile>((resolve, reject) => {
		const element = document.createElement('script');
		element.src = retrySrc(params.src, failures);
		if (params.nonce) {
			element.nonce = params.nonce;
		}
		const settle = () => {
			element.remove();
			pending = undefined;
			const file = published(params.version);
			if (file) {
				resolve(file);
				return;
			}
			failures += 1;
			reject(
				new Error(
					`@inth/sdk: ${params.src} did not load, or is from another release.`
				)
			);
		};
		element.addEventListener('load', settle);
		element.addEventListener('error', settle);
		document.head.append(element);
	});
	return pending;
};

/**
 * Build a {@link SessionUILoader} for a hosted script tag, resolving
 * `inth.session.js` from `__inthSessionSrc`, `data-session-src`, or next to
 * `own`.
 *
 * @internal
 */
export const createSessionFileLoader = function createSessionFileLoader(
	own: HTMLScriptElement | null
): SessionUILoader {
	return (loadOptions) => {
		const src = partSrc('session', own, own?.src);
		if (!src) {
			return Promise.reject(
				new Error('@inth/sdk: no URL for inth.session.js is known.')
			);
		}
		const nonce =
			loadOptions?.nonce ||
			own?.getAttribute('data-nonce') ||
			(own as Partial<HTMLOrSVGElement> | null)?.nonce ||
			undefined;
		return loadSessionFile({ nonce, src, version: packageVersion });
	};
};
