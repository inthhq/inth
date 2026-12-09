import { rightExercised } from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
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
	/**
	 * Whether a right asks for California's opt-out icon. Without it the
	 * link carries the choicemark.
	 */
	readonly icon: boolean;
	readonly label: string;
	/** The right the label names, which a press on the link exercises. */
	readonly right?: string;
	/** The status the link shows beside it once `right` is exercised. */
	readonly status?: string;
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

export const sessionPrivacyChoicesLink = function sessionPrivacyChoicesLink(
	session: SessionSurface
): PrivacyChoicesLinkProjection | null {
	if (!hasControls(session)) {
		return null;
	}
	const { marked } = primaryRightOf(session);
	const right = sessionPrivacyChoicesRight(session);
	const projection: PrivacyChoicesLinkProjection = {
		icon: marked !== undefined,
		label:
			(right ? session.text.persistentLinkLabel(right) : '') ||
			session.text.ui('link.privacy-choices'),
	};
	if (!right) {
		return projection;
	}
	return rightExercised(right)
		? { ...projection, right: right.id, status: session.exercisedText }
		: { ...projection, right: right.id };
};
