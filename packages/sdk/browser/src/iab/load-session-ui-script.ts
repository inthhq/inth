/**
 * Script-tag loader for `inth.session.js` (`window.__inthSessionUI`), used by
 * `inth.iab.js` when running on a policies session. Delegates to
 * `createSessionFileLoader` so version verification, `data-session-src` /
 * `__inthSessionSrc` overrides, and retry query parameters work identically
 * across every script-tag build.
 */

import { createSessionFileLoader } from '../ui/load-session-file';
import type {
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from '../ui/session-ui';

export type MountSessionUIFn = (
	session: SurfaceSession,
	options?: SessionUIOptions
) => SessionUIHandle;

const findIABScript = (): HTMLScriptElement | null => {
	const scripts = document.querySelectorAll<HTMLScriptElement>('script[src]');
	for (const script of scripts) {
		if (/\/inth\.iab\.js(?:[?#]|$)/u.test(script.src)) {
			return script;
		}
	}
	return null;
};

export const loadSessionUI = async function loadSessionUI(
	nonce?: string
): Promise<MountSessionUIFn> {
	const file = await createSessionFileLoader(findIABScript())({ nonce });
	return file.mountSessionUI;
};
