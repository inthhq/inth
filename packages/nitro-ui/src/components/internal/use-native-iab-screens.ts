/**
 * Hand an IAB TCF policy's choice to the native screens.
 *
 * SwiftUI and Compose draw the folding IAB banner, which lists the vendors and
 * Google's ad tech providers (Additional Consent v2) before a save, and the
 * IAB settings behind it. NitroUI views carry no accessibility roles or state,
 * so a second IAB UI drawn here could neither match those screens for a
 * screen reader nor share their certification. The stock components draw
 * nothing for an IAB policy and open the native screens instead.
 */

import { useContext, useEffect, useLayoutEffect, useRef } from 'react';

import {
	getNativeAppLifecycle,
	presentConsentPrompt,
	presentPreferences,
} from '../../native';
import type { ConsentClient } from '../../native/create-consent-client';
import { linksNativeUI } from '../../provider/configure-auto-present';
import { ConsentPresentingContext } from '../../provider/consent-presenting-context';
import { isPrivacyPolicyUrl } from '../../provider/privacy-policy-url';

/** Metro's build flag; undefined outside a NitroUI bundle. */
declare const __DEV__: boolean | undefined;

let warned = false;

const warnOnce = (reason: string): void => {
	if (warned || typeof __DEV__ === 'undefined' || !__DEV__) {
		return;
	}
	warned = true;
	console.warn(
		`Inth: this policy uses IAB TCF, so the consent choice is made on the stock native screens, and ${reason}. Use the headless IAB hooks (useIAB) to draw your own TCF screen.`
	);
};

/**
 * The URL to open the native screens with, or `null` when they cannot open.
 */
const nativeScreensUrl = (
	client: ConsentClient,
	privacyPolicyUrl: string | undefined
): string | null => {
	if (!linksNativeUI(client)) {
		warnOnce('this build has none (inth.nativeUI is false)');
		return null;
	}
	if (privacyPolicyUrl === undefined || !isPrivacyPolicyUrl(privacyPolicyUrl)) {
		warnOnce('<InthProvider> has no HTTPS privacyPolicyUrl to open them with');
		return null;
	}
	return privacyPolicyUrl;
};

/** Open a native screen; a refusal (no foreground window) leaves nothing to do. */
const openNative = async (open: () => Promise<unknown>): Promise<void> => {
	try {
		await open();
	} catch {
		// The person can open settings again once the app is in front.
	}
};

/**
 * Open the native IAB prompt while one is owed, unless the provider presents
 * it by itself.
 *
 * @param client - The consent client.
 * @param owed - Whether the IAB prompt should show.
 */
export const useNativeIabPrompt = function useNativeIabPrompt(
	client: ConsentClient,
	owed: boolean
): void {
	const { autoPresents, privacyPolicyUrl } = useContext(
		ConsentPresentingContext
	);
	useEffect(() => {
		if (!owed || autoPresents) {
			return;
		}
		const url = nativeScreensUrl(client, privacyPolicyUrl);
		if (url === null) {
			return;
		}
		let live = true;
		let retry: { remove: () => void } | null = null;
		// Native drops a prompt it could not show for want of a foreground window,
		// and coming back to the front changes nothing this effect watches, so it
		// asks again the next time the app is active.
		const open = async (): Promise<void> => {
			try {
				await presentConsentPrompt(url);
			} catch {
				if (!live) {
					return;
				}
				retry = getNativeAppLifecycle().addActiveListener(() => {
					retry?.remove();
					retry = null;
					void open();
				});
			}
		};
		void open();
		return () => {
			live = false;
			retry?.remove();
		};
	}, [autoPresents, client, owed, privacyPolicyUrl]);
};

/**
 * Open the native IAB settings when `open` turns true, then report the
 * JavaScript surface closed: the native screens own it from there.
 *
 * @param client - The consent client.
 * @param open - Whether the app asked for the settings.
 * @param onHandedOff - Called once the request went to native.
 */
export const useNativeIabPreferences = function useNativeIabPreferences(
	client: ConsentClient,
	open: boolean,
	onHandedOff: () => void
): void {
	const { privacyPolicyUrl } = useContext(ConsentPresentingContext);
	// Read through a ref: a new callback each render must not reopen the screens.
	const handedOff = useRef(onHandedOff);
	useLayoutEffect(() => {
		handedOff.current = onHandedOff;
	}, [onHandedOff]);
	useEffect(() => {
		if (!open) {
			return;
		}
		const url = nativeScreensUrl(client, privacyPolicyUrl);
		if (url !== null) {
			void openNative(() => presentPreferences(url));
		}
		handedOff.current();
	}, [client, open, privacyPolicyUrl]);
};
