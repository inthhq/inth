/**
 * Reference-counted `<style>` mount for the shared contract-2 session CSS.
 * Kept separate from `session-parts.ts` so deferred Nuxt startup can mount the
 * small stylesheet without importing settings controls or surface helpers.
 *
 * @packageDocumentation
 * @internal
 */

import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';

const SESSION_STYLE_ID = 'inth-session-css';
const sessionStyleUsers = new Map<HTMLElement, number>();

/**
 * Mounts the shared session CSS (`.inth-equal-weight`, `.inth-opt-out-icon`)
 * into `document.head` with reference counting, and returns a cleanup handle.
 *
 * @internal
 */
export const mountSessionStyle = function mountSessionStyle(
	nonce?: string
): () => void {
	if (typeof document === 'undefined') {
		return () => undefined;
	}
	const existing = document.getElementById(SESSION_STYLE_ID);
	const style = existing ?? document.createElement('style');
	style.id = SESSION_STYLE_ID;
	if (nonce) {
		style.setAttribute('nonce', nonce);
	}
	style.textContent = SESSION_CSS;
	if (existing && !sessionStyleUsers.has(existing)) {
		return () => undefined;
	}
	if (!existing) {
		document.head.append(style);
	}
	sessionStyleUsers.set(style, (sessionStyleUsers.get(style) ?? 0) + 1);
	let released = false;
	return () => {
		if (released) {
			return;
		}
		released = true;
		const users = (sessionStyleUsers.get(style) ?? 1) - 1;
		if (users > 0) {
			sessionStyleUsers.set(style, users);
			return;
		}
		sessionStyleUsers.delete(style);
		style.remove();
	};
};
