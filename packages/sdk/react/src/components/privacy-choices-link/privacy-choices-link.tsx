'use client';

import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import * as partsSheet from '@inth/sdk/ui/styles/sheets/parts';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { rightExercised } from '@inth/sdk/ui/utils/envelope-surface';
import {
	createElement,
	forwardRef as createForwardRef,
	Fragment,
	isValidElement,
	useContext,
} from 'react';
import type { MouseEvent, ReactElement, ReactNode, Ref } from 'react';

import { ConsentButton } from '~/components/shared/primitives/consent-button';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';
import {
	SurfaceStyles,
	useSurfaceSheetsReady,
} from '~/components/shared/surface-styles';
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import { PrivacyChoicesIcon } from '~/components/shared/ui/privacy-choices-icon';
import {
	FirstPaintRightPressContext,
	useFirstPaintPrivacyChoicesLink,
	useSessionSurface,
} from '~/context/session-surface-context';
import { DeferredSessionContext } from '~/deferred/deferred-session-context';
import { useTheme } from '~/hooks/use-theme';

import {
	NoticeAtCollectionLink,
	SignalStatus,
} from './notice-at-collection-link';
import {
	sessionPrivacyChoicesLink,
	sessionPrivacyChoicesRight,
} from './session-privacy-choices-link.model';
import type { PrivacyChoicesLinkProjection } from './session-privacy-choices-link.model';

// Standalone links need the icon rules even when no consent panel mounts.
const LINK_SHEETS = [tokensSheet, partsSheet] as const;

/**
 * Footer link for privacy choices and US state opt-out regions, driven by
 * the policies session's envelope. When it shows a right's title, such as
 * California's "Do Not Sell or Share My Personal Information", a press
 * exercises that right as the persistent link does and shows its status.
 * Otherwise it opens the preference center.
 */
export interface PrivacyChoicesLinkProps extends Omit<
	ConsentButtonProps,
	'children' | 'variant'
> {
	/**
	 * With `asChild`, the element to render as the link. The active policy
	 * supplies its label and icon.
	 */
	children?: ReactNode;
}

/**
 * The press the persistent link with the same title makes, or `null` when
 * the link names no right. Before a deferred root's engine loads, the
 * root keeps the press for the engine; before a compact first paint's
 * session has a surface, the session provider keeps it.
 */
const rightPress = function rightPress(
	session: ReturnType<typeof useSessionSurface>,
	right: ReturnType<typeof sessionPrivacyChoicesRight>,
	keep: ((control: string) => void) | null | undefined,
	fallbackLink: PrivacyChoicesLinkProjection | null | undefined
): (() => void) | null {
	if (session) {
		return right
			? () => session.persistent.actions.pressRight(right.id, session.host)
			: null;
	}
	const early = fallbackLink?.right;
	return early && keep ? () => keep(early) : null;
};

/** The status beside the link: the session's, else the server's projection. */
const statusOf = (
	session: ReturnType<typeof useSessionSurface>,
	right: ReturnType<typeof sessionPrivacyChoicesRight>,
	fallbackLink: PrivacyChoicesLinkProjection | null | undefined
): string | null => {
	if (session) {
		return right && rightExercised(right) ? session.exercisedText : null;
	}
	return fallbackLink?.status ?? null;
};

/**
 * The click for a link named after a right: the caller's handler, then
 * `press`. With no press, the caller's handler alone, and the button opens
 * the settings.
 */
const pressRightOnClick = function pressRightOnClick(
	press: (() => void) | null,
	onClick: PrivacyChoicesLinkProps['onClick']
): PrivacyChoicesLinkProps['onClick'] {
	if (!press) {
		return onClick;
	}
	return (event: MouseEvent<HTMLButtonElement>) => {
		onClick?.(event);
		if (event.defaultPrevented) {
			return;
		}
		event.preventDefault();
		press();
	};
};

/**
 * Where the link comes from: the live session once it has a link, else
 * the server's projection, with whoever keeps a press made before then.
 */
const useLinkSource = function useLinkSource() {
	const surface = useSessionSurface();
	const deferredSession = useContext(DeferredSessionContext);
	const firstPaintLink = useFirstPaintPrivacyChoicesLink();
	const pressFirstPaintRight = useContext(FirstPaintRightPressContext);
	const fallbackLink = deferredSession?.attached
		? undefined
		: (deferredSession?.privacyChoicesLink ?? firstPaintLink);
	// A session still starting has no controls yet: until it has, the link
	// is the server's projection, and so are its press and status.
	const liveLink = surface ? sessionPrivacyChoicesLink(surface) : null;
	return {
		fallbackLink,
		keep: deferredSession?.pressRight ?? pressFirstPaintRight,
		link: liveLink ?? fallbackLink ?? null,
		session: liveLink ? surface : null,
	};
};

export const PrivacyChoicesLink = createForwardRef<
	HTMLButtonElement,
	PrivacyChoicesLinkProps
>(({ children, noStyle = true, asChild, onClick, ...props }, ref) => {
	const { noStyle: themeNoStyle } = useTheme();
	const { fallbackLink, keep, link: sessionLink, session } = useLinkSource();
	const noIconStyles = themeNoStyle || !sessionLink || sessionLink.hidden;
	useSurfaceSheetsReady(LINK_SHEETS, noIconStyles);
	if (!sessionLink) {
		return null;
	}
	const asChildElement =
		asChild && isValidElement<{ children?: ReactNode }>(children)
			? (children as ReactElement<{ children?: ReactNode }>)
			: null;

	// California's opt-out icon follows the label where a right asks for it;
	// everywhere else the choicemark leads it.
	const linkContent: ReactNode[] = sessionLink.icon
		? [
				sessionLink.label,
				<OptOutIcon
					key="icon"
					className={themeNoStyle ? undefined : legalLinkStyles.optOutIcon}
					sized={!themeNoStyle}
				/>,
			]
		: [
				<PrivacyChoicesIcon
					key="icon"
					className={
						themeNoStyle ? undefined : legalLinkStyles.privacyChoicesIcon
					}
					data-testid="privacy-choices-icon"
					height={themeNoStyle ? undefined : 18}
					width={themeNoStyle ? undefined : 18}
				/>,
				sessionLink.label,
			];

	const buttonContent: ReactNode = asChildElement
		? createElement(
				asChildElement.type,
				{ ...asChildElement.props, key: asChildElement.key },
				...linkContent
			)
		: createElement(Fragment, null, ...linkContent);

	// The right the label names: the link exercises it, as the persistent
	// link with the same title does, instead of opening the settings.
	const right = session ? sessionPrivacyChoicesRight(session) : null;
	const status = statusOf(session, right, fallbackLink);

	return (
		<>
			{sessionLink.hidden ? null : (
				<>
					<SurfaceStyles
						sheets={LINK_SHEETS}
						noStyle={themeNoStyle}
					/>
					<ConsentButton
						ref={ref as Ref<HTMLButtonElement>}
						action="open-consent-dialog"
						asChild={asChild}
						noStyle={noStyle}
						data-testid="privacy-choices-link"
						{...props}
						onClick={pressRightOnClick(
							rightPress(session, right, keep, fallbackLink),
							onClick
						)}
					>
						{buttonContent}
					</ConsentButton>
					{status === null ? null : (
						<output data-testid="privacy-choices-link-status"> {status}</output>
					)}
				</>
			)}
			<NoticeAtCollectionLink className={props.className} />
			<SignalStatus
				fallback={fallbackLink?.signalStatus}
				surface={session}
			/>
		</>
	);
});

PrivacyChoicesLink.displayName = 'PrivacyChoicesLink';
