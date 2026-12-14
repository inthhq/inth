import type {
	FirstPaintNoticeAtCollection,
	FirstPaintSignalStatus,
} from '@inth/sdk/session';
import { showsOptOutIcon } from '@inth/sdk/surface-actions';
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
	 * True when the policy carries a Notice at Collection or signal-status
	 * control without any privacy-choices button controls (notice-only policy).
	 */
	readonly hidden?: boolean;
	/**
	 * Whether the footer shows the California mark after resolving required and optional artwork.
	 */
	readonly icon: boolean;
	readonly label: string;
	/** The right the label names, which a press on the link exercises. */
	readonly right?: string;
	/** The status the link shows beside it once `right` is exercised. */
	readonly status?: string;
	/** Notice at Collection link when the policy asks for one. */
	readonly noticeAtCollection?: FirstPaintNoticeAtCollection;
	/** Signal status line (such as GPC) when the policy asks for one. */
	readonly signalStatus?: FirstPaintSignalStatus;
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

const sessionNoticeAtCollection = function sessionNoticeAtCollection(
	session: SessionSurface
): FirstPaintNoticeAtCollection | undefined {
	const nac = session.persistent.noticeAtCollection;
	const nacLabel = nac ? session.text.persistentLinkLabelOf(nac) : null;
	if (!(nac && nacLabel && nacLabel.text !== '')) {
		return undefined;
	}
	return nacLabel.lang === session.text.language
		? { control: nac.id, href: session.noticeHref, label: nacLabel.text }
		: {
				control: nac.id,
				href: session.noticeHref,
				label: nacLabel.text,
				lang: nacLabel.lang,
			};
};

const sessionSignalStatus = function sessionSignalStatus(
	session: SessionSurface
): FirstPaintSignalStatus | undefined {
	const signal = session.persistent.signalStatus;
	const signalLabel = signal ? session.text.labelOf(signal) : null;
	if (!(signal && signalLabel && signalLabel.text !== '')) {
		return undefined;
	}
	return signalLabel.lang === session.text.language
		? { control: signal.id, label: signalLabel.text }
		: {
				control: signal.id,
				label: signalLabel.text,
				lang: signalLabel.lang,
			};
};

const attachLinkExtras = function attachLinkExtras(
	projection: {
		-readonly [
			Key in keyof PrivacyChoicesLinkProjection
		]: PrivacyChoicesLinkProjection[Key];
	},
	noticeAtCollection: FirstPaintNoticeAtCollection | undefined,
	signalStatus: FirstPaintSignalStatus | undefined
): PrivacyChoicesLinkProjection {
	if (noticeAtCollection) {
		projection.noticeAtCollection = noticeAtCollection;
	}
	if (signalStatus) {
		projection.signalStatus = signalStatus;
	}
	return projection;
};

export const sessionPrivacyChoicesLink = function sessionPrivacyChoicesLink(
	session: SessionSurface
): PrivacyChoicesLinkProjection | null {
	const noticeAtCollection = sessionNoticeAtCollection(session);
	const signalStatus = sessionSignalStatus(session);

	if (!hasControls(session)) {
		if (!(noticeAtCollection || signalStatus)) {
			return null;
		}
		return attachLinkExtras(
			{ hidden: true, icon: false, label: '' },
			noticeAtCollection,
			signalStatus
		);
	}
	const { marked } = primaryRightOf(session);
	const right = sessionPrivacyChoicesRight(session);
	const projection: {
		-readonly [
			Key in keyof PrivacyChoicesLinkProjection
		]: PrivacyChoicesLinkProjection[Key];
	} = {
		icon: showsOptOutIcon(marked !== undefined, session.appearance),
		label:
			(right ? session.text.persistentLinkLabel(right) : '') ||
			session.text.ui(
				session.persistent.rights.length || session.rightEntries.length
					? 'link.privacy-choices'
					: 'settingsLink.label'
			),
	};
	if (right) {
		projection.right = right.id;
		if (rightExercised(right)) {
			projection.status = session.exercisedText;
		}
	}
	return attachLinkExtras(projection, noticeAtCollection, signalStatus);
};
