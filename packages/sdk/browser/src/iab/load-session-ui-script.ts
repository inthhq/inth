/**
 * Script-tag loader for `inth.session.js` (`window.__inthSessionUI`), used by
 * `inth.iab.js` when running on a policies session (`data-contract="policies"`).
 */

import type {
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from '../ui/session-ui';
import { version } from '../version';

export type MountSessionUIFn = (
	session: SurfaceSession,
	options?: SessionUIOptions
) => SessionUIHandle;

interface SessionUIGlobal {
	mountSessionUI?: MountSessionUIFn;
	version?: string;
}

const SESSION_UI_KEY = '__inthSessionUI';

let pending: Promise<MountSessionUIFn> | undefined;

const readGlobal = (): MountSessionUIFn | null => {
	const g = (window as unknown as Record<string, unknown>)[SESSION_UI_KEY] as
		| SessionUIGlobal
		| undefined;
	return typeof g?.mountSessionUI === 'function' ? g.mountSessionUI : null;
};

const sessionScriptSrc = (): string | null => {
	const scripts = document.querySelectorAll<HTMLScriptElement>('script[src]');
	for (const script of scripts) {
		if (/\/inth\.iab\.js(?:[?#]|$)/u.test(script.src)) {
			return new URL(
				`inth.session.js?v=${version}`,
				new URL(script.src, location.href)
			).href;
		}
	}
	return null;
};

export const loadSessionUI = function loadSessionUI(
	nonce?: string
): Promise<MountSessionUIFn> {
	const existing = readGlobal();
	if (existing) {
		return Promise.resolve(existing);
	}
	const src = sessionScriptSrc();
	if (!src) {
		return Promise.reject(
			new Error('@inth/sdk: unable to locate inth.session.js beside inth.iab.js.')
		);
	}
	pending ??= new Promise<MountSessionUIFn>((resolve, reject) => {
		const el = document.createElement('script');
		el.src = src;
		if (nonce) {
			el.nonce = nonce;
		}
		const done = () => {
			el.remove();
			pending = undefined;
			const loaded = readGlobal();
			if (loaded) {
				resolve(loaded);
			} else {
				reject(new Error(`@inth/sdk: ${src} did not load.`));
			}
		};
		el.addEventListener('load', done);
		el.addEventListener('error', done);
		document.head.append(el);
	});
	return pending;
};
