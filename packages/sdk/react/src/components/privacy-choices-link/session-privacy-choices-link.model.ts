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
	const persistentRights = session.persistent.rights;
	const entryRights = session.rightEntries.map((entry) => entry.control);
	const rights = [...persistentRights, ...entryRights];
	const marked = rights.find((control) => control.icon === OPT_OUT_ICON_KIND);
	let primaryRight = marked;
	if (primaryRight === undefined) {
		if (persistentRights.length === 1) {
			[primaryRight] = persistentRights;
		} else if (persistentRights.length === 0 && entryRights.length === 1) {
			[primaryRight] = entryRights;
		}
	}
	return {
		icon: marked !== undefined,
		label:
			(primaryRight ? session.text.persistentLinkLabel(primaryRight) : '') ||
			session.text.ui('link.privacy-choices'),
	};
};
