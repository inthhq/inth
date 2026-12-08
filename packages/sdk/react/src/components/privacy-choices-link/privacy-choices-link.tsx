'use client';

import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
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
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import {
	FirstPaintRightPressContext,
	useFirstPaintPrivacyChoicesLink,
	useSessionSurface,
} from '~/context/session-surface-context';
import { DeferredSessionContext } from '~/deferred/deferred-session-context';
import { useTheme } from '~/hooks/use-theme';

import {
	sessionPrivacyChoicesLink,
	sessionPrivacyChoicesRight,
} from './session-privacy-choices-link.model';
import type { PrivacyChoicesLinkProjection } from './session-privacy-choices-link.model';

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
	if (!sessionLink) {
		return null;
	}
	const asChildElement =
		asChild && isValidElement<{ children?: ReactNode }>(children)
			? (children as ReactElement<{ children?: ReactNode }>)
			: null;

	const icon = sessionLink.icon ? (
		<OptOutIcon
			className={themeNoStyle ? undefined : legalLinkStyles.optOutIcon}
			sized={!themeNoStyle}
		/>
	) : null;

	let buttonContent: ReactNode = sessionLink.label;
	if (asChildElement) {
		buttonContent = createElement(
			asChildElement.type,
			{ ...asChildElement.props, key: asChildElement.key },
			sessionLink.label,
			icon
		);
	} else if (icon) {
		buttonContent = createElement(Fragment, null, sessionLink.label, icon);
	}

	// The right the label names: the link exercises it, as the persistent
	// link with the same title does, instead of opening the settings.
	const right = session ? sessionPrivacyChoicesRight(session) : null;
	const status = statusOf(session, right, fallbackLink);

	return (
		<>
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
	);
});

PrivacyChoicesLink.displayName = 'PrivacyChoicesLink';
