/**
 * Taking over from the static banner that `consentManifest()` from
 * `@inth/solid/vite` puts in `index.html`.
 *
 * The build renders the stock choice banner hidden, with the stylesheets it
 * needs in `<head>`. An inline script shows it when the page's early
 * `/v1/consent/init` names the policy it was rendered for, before the app's
 * bundle has run. The app then starts as it always does: when its banner
 * mounts, the static one leaves in the same frame, and when the session
 * owes no choice banner, it leaves without a replacement.
 */
import type { ConsentSnapshot } from '@inth/sdk/engine';
import { removeStaticBannerFromDom } from '@inth/sdk/runtime/deferred-boot';
import {
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
} from '@inth/sdk/runtime/page-globals';
import type { EarlyConsentTapQueue } from '@inth/sdk/runtime/page-globals';

import { STATIC_BANNER_SHEET_ATTR } from '../../runtime/static-banner-sheets.model';

/**
 * Removes the static banner and the stylesheets the build wrote for it.
 * `SurfaceStyles` renders the app banner's own sheets beside it, so the
 * page keeps one copy of each. Does nothing on a page without them.
 *
 * @internal
 */
export const removeStaticBanner = function removeStaticBanner(): void {
	if (typeof document === 'undefined') {
		return;
	}
	removeStaticBannerFromDom();
	for (const sheet of document.querySelectorAll(
		`style[${STATIC_BANNER_SHEET_ATTR}]`
	)) {
		sheet.remove();
	}
};

/**
 * Removes the static banner when no banner takes its place, and drops what
 * its early-tap script holds: a tap on a banner that left unreplaced
 * records nothing, and must not hide or answer a banner that shows later.
 * The script stops listening, and the style a tap hid the banner with goes.
 *
 * A queue the app's banner already claimed is left alone: its replay owns
 * the hide style until the banner it answered has left.
 *
 * @internal
 */
export const dropStaticBanner = function dropStaticBanner(): void {
	if (typeof document === 'undefined') {
		return;
	}
	removeStaticBanner();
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
 * Whether the settled session owes no choice banner, which is the only
 * first layer the static banner stands in for: a stored choice, a notice,
 * a policy without a prompt, or a failed `/v1/consent/init`. `false` while
 * the session is still pending.
 *
 * @internal
 */
export const owesNoChoiceBanner = function owesNoChoiceBanner(
	snapshot: ConsentSnapshot
): boolean {
	return sessionSettled(snapshot) && snapshot.session?.firstLayer !== 'choice';
};
