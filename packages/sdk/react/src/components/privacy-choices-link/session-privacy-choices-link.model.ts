import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import type { SessionSurface } from '~/context/session-surface-context';

/**
 * Minimal projection of `PrivacyChoicesLink` derived from a policies session
 * surface. Embedded in `ConsentBoot` on the server so deferred roots hydrate
 * the link in place before the consent engine attaches.
 *
 * @internal
 */
export interface PrivacyChoicesLinkProjection {
	readonly icon: boolean;
	readonly label: string;
}

export const sessionPrivacyChoicesLink = function sessionPrivacyChoicesLink(
	session: SessionSurface
): PrivacyChoicesLinkProjection | null {
	const hasControls =
		session.rightEntries.length > 0 ||
		session.rowViews.length > 0 ||
		(session.settings?.orderedActions.length ?? 0) > 0;
	if (!hasControls) {
		return null;
	}
	const rights = [
		...session.persistent.rights,
		...session.rightEntries.map((entry) => entry.control),
	];
	const marked = rights.find((control) => control.icon === OPT_OUT_ICON_KIND);
	// The link carries the CPPA opt-out icon in every region.
	return {
		icon: true,
		label: marked
			? session.text.persistentLinkLabel(marked)
			: session.text.ui('link.privacy-choices'),
	};
};
