import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import type { SessionSurface } from '../../runtime/session-surface';

/** What `PrivacyChoicesLink` shows for a session surface. */
export interface PrivacyChoicesLinkProjection {
	/** Whether a right asks for the California opt-out icon. */
	readonly icon: boolean;
	/** The link's text. */
	readonly label: string;
}

/**
 * The label and icon of the privacy choices link for a session surface,
 * or `null` when its settings offer nothing: no right, no row and no
 * action, so the link would open nothing.
 *
 * The label is the one right the policy names the link after, the right
 * that carries the opt-out icon first, else the policy's
 * `link.privacy-choices` text.
 *
 * @internal
 */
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
	const marked = [...persistentRights, ...entryRights].find(
		(control) => control.icon === OPT_OUT_ICON_KIND
	);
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
