/**
 * Announce a surface when it appears.
 *
 * NitroUI views carry no accessibility properties, so a consent banner can
 * cover the app without VoiceOver or TalkBack saying so. The native module
 * speaks the surface's title once per open, not on every re-render under it.
 */

import { useEffect } from 'react';

import { getNativeInth } from '../../native/get-native-inth';

/**
 * How the surface appears: `announcement` over the app, as a banner does, or
 * `screen` when it replaces what was on screen, as the full-screen dialog
 * does. On iOS `screen` also moves VoiceOver to the new screen.
 */
export type AnnounceKind = 'announcement' | 'screen';

const announce = (kind: AnnounceKind, message: string): void => {
	let nativeModule: ReturnType<typeof getNativeInth>;
	try {
		nativeModule = getNativeInth();
	} catch {
		// No native module (a test renderer, a web preview): nobody to speak to.
		return;
	}
	if (kind === 'screen') {
		nativeModule.announceScreenChange?.(message);
		return;
	}
	nativeModule.announceForAccessibility?.(message);
};

/**
 * Announce one message each time a surface opens.
 *
 * @param open - Whether the surface is open.
 * @param message - What to announce; nothing when empty.
 * @param kind - How the surface appears.
 */
export const useAnnounceOnOpen = function useAnnounceOnOpen(
	open: boolean,
	message: string,
	kind: AnnounceKind = 'announcement'
): void {
	useEffect(() => {
		if (!open || message === '') {
			return;
		}
		announce(kind, message);
	}, [kind, message, open]);
};
