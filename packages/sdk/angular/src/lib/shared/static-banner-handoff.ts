/**
 * Taking over from the static banner that `addFirstPaint()` from
 * `@inth/angular/first-paint` puts in a client-rendered app's `index.html`.
 *
 * The build renders the stock choice banner hidden, with the stylesheets it
 * needs in `<head>` as `<style data-inth-styles>` elements. An inline script
 * shows it when the page's early `/v1/consent/init` names the policy it was
 * rendered for, before the app's bundle has run. The app then starts as it
 * always does: `ConsentStyles` finds the sheets already in the page and
 * keeps them, the banner's surface replaces the static one in the frame it
 * first renders, and when the session owes no choice banner the static one
 * leaves without a replacement.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentSnapshot } from '@inth/sdk/engine';
import { removeStaticBannerFromDom } from '@inth/sdk/runtime/deferred-boot';
import {
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
	STATIC_BANNER_ATTR,
} from '@inth/sdk/runtime/page-globals';
import type { EarlyConsentTapQueue } from '@inth/sdk/runtime/page-globals';

/**
 * Removes the static banner. Does nothing on a page without one, or on the
 * server.
 *
 * @internal
 */
export const removeStaticBanner = function removeStaticBanner(): void {
	if (typeof document === 'undefined') {
		return;
	}
	removeStaticBannerFromDom();
};

/**
 * Removes the static banner when no banner takes its place, and drops what
 * its early-tap script holds: a tap on a banner that left unreplaced
 * records nothing, and must not hide or answer a banner that shows later.
 *
 * A queue the app's banner already claimed is left alone: its replay owns
 * the hide style until the banner it answered has left. A page without a
 * static banner is left alone too, so a server-rendered banner's taps
 * still replay.
 *
 * @internal
 */
export const dropStaticBanner = function dropStaticBanner(): void {
	// The early-tap queue is shared with a server-rendered banner's script:
	// only a page that holds the static banner gives this one a say over it.
	if (
		typeof document === 'undefined' ||
		!document.querySelector(`[${STATIC_BANNER_ATTR}]`)
	) {
		return;
	}
	removeStaticBannerFromDom();
	const slots = window as unknown as Record<
		string,
		EarlyConsentTapQueue | undefined
	>;
	const queue = slots[EARLY_TAPS_WINDOW_KEY];
	if (!queue?.stop) {
		return;
	}
	slots[EARLY_TAPS_WINDOW_KEY] = {};
	queue.stop();
	document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
};

/**
 * Whether the session has answered its first `/v1/consent/init`, or failed
 * to: what it owes is known from here on.
 */
const sessionSettled = function sessionSettled(
	snapshot: ConsentSnapshot
): boolean {
	return (
		!snapshot.policyPending &&
		(snapshot.externalPermissions !== undefined ||
			(snapshot.session !== null &&
				snapshot.session !== undefined &&
				snapshot.session.status !== 'pending'))
	);
};

/**
 * Whether the settled session owes no choice banner, the only first layer
 * the static banner stands in for: a stored choice, a notice, a policy
 * without a prompt, or a failed `/v1/consent/init`. `false` while the
 * session is still pending.
 *
 * @internal
 */
export const owesNoChoiceBanner = function owesNoChoiceBanner(
	snapshot: ConsentSnapshot
): boolean {
	return sessionSettled(snapshot) && snapshot.session?.firstLayer !== 'choice';
};
