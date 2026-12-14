import { showsOptOutIcon } from '@inth/sdk/surface-actions';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import type { SessionSurface } from '../../runtime/session-surface';

/** What `PrivacyChoicesLink` shows for a session surface. */
export interface PrivacyChoicesLinkProjection {
	/**
	 * Whether the footer shows the California mark after resolving required and optional artwork.
	 */
	readonly icon: boolean;
	/** The link's text. */
	readonly label: string;
}

/** Whether `session` has anything for the link to open. */
const hasControls = (session: SessionSurface): boolean =>
	session.rightEntries.length > 0 ||
	session.rowViews.length > 0 ||
	(session.settings?.orderedActions.length ?? 0) > 0;

/** The marked right, else the only persistent right, else the only right. */
const primaryRightOf = function primaryRightOf(session: SessionSurface): {
	readonly marked: SurfaceControl | undefined;
	readonly primary: SurfaceControl | undefined;
} {
	const persistentRights = session.persistent.rights;
	const entryRights = session.rightEntries.map((entry) => entry.control);
	const marked = [...persistentRights, ...entryRights].find(
		(control) => control.icon === OPT_OUT_ICON_KIND
	);
	let primary = marked;
	if (primary === undefined) {
		if (persistentRights.length === 1) {
			[primary] = persistentRights;
		} else if (persistentRights.length === 0 && entryRights.length === 1) {
			[primary] = entryRights;
		}
	}
	return { marked, primary };
};

/**
 * The right whose title the link shows, or `null` when it shows the
 * policy's settings link text. A press on the link presses this right, as
 * the persistent link with the same title does.
 *
 * @internal
 */
export const sessionPrivacyChoicesRight = function sessionPrivacyChoicesRight(
	session: SessionSurface
): SurfaceControl | null {
	if (!hasControls(session)) {
		return null;
	}
	const { primary } = primaryRightOf(session);
	return primary && session.text.persistentLinkLabel(primary) !== ''
		? primary
		: null;
};

/**
 * The label and icon of the privacy choices link for a session surface,
 * or `null` when its settings offer nothing: no right, no row and no
 * action, so the link would open nothing.
 *
 * The label is the one right the policy names the link after, the right
 * that carries the opt-out icon first, else the policy's
 * generic rights text. With settings alone, use the settings label.
 *
 * @internal
 */
export const sessionPrivacyChoicesLink = function sessionPrivacyChoicesLink(
	session: SessionSurface
): PrivacyChoicesLinkProjection | null {
	if (!hasControls(session)) {
		return null;
	}
	const { marked, primary } = primaryRightOf(session);
	return {
		icon: showsOptOutIcon(marked !== undefined, session.appearance),
		label:
			(primary ? session.text.persistentLinkLabel(primary) : '') ||
			session.text.ui(
				session.persistent.rights.length || session.rightEntries.length
					? 'link.privacy-choices'
					: 'settingsLink.label'
			),
	};
};
