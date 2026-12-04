'use client';

import type { OptOutLinkVariant } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { warnIgnoredPrivacyChoicesLinkProps } from '@inth/sdk/ui/utils/privacy-choices-link-warning';
import {
	createElement,
	forwardRef as createForwardRef,
	Fragment,
	isValidElement,
	useContext,
} from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';

import { ConsentButton } from '~/components/shared/primitives/consent-button';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import {
	useFirstPaintPrivacyChoicesLink,
	useSessionSurface,
} from '~/context/session-surface-context';
import { DeferredSessionContext } from '~/deferred/deferred-session-context';
import { useTheme } from '~/hooks/use-theme';

import { sessionPrivacyChoicesLink } from './session-privacy-choices-link.model';

/**
 * Footer link for privacy choices and US state opt-out regions that opens the
 * preference center, driven by the policies session's envelope.
 */
export interface PrivacyChoicesLinkProps extends Omit<
	ConsentButtonProps,
	'children' | 'variant'
> {
	/**
	 * @deprecated Ignored on the policies session (except the host element when
	 * `asChild` is set): the active policy decides the link's label and icon.
	 */
	children?: ReactNode;
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	variant?: OptOutLinkVariant;
}

const resolvePrivacyChoicesLink = (
	session: ReturnType<typeof useSessionSurface>,
	fallbackLink: ReturnType<typeof useFirstPaintPrivacyChoicesLink> | undefined
) =>
	(session ? sessionPrivacyChoicesLink(session) : null) ?? fallbackLink ?? null;

export const PrivacyChoicesLink = createForwardRef<
	HTMLButtonElement,
	PrivacyChoicesLinkProps
>(({ children, noStyle = true, variant, asChild, ...props }, ref) => {
	const { noStyle: themeNoStyle } = useTheme();
	const session = useSessionSurface();
	const deferredSession = useContext(DeferredSessionContext);
	const firstPaintLink = useFirstPaintPrivacyChoicesLink();
	const fallbackLink = deferredSession?.attached
		? undefined
		: (deferredSession?.privacyChoicesLink ?? firstPaintLink);

	if (!session && !fallbackLink) {
		return null;
	}
	const asChildElement =
		asChild && isValidElement<{ children?: ReactNode }>(children)
			? (children as ReactElement<{ children?: ReactNode }>)
			: null;
	warnIgnoredPrivacyChoicesLinkProps({
		children: asChildElement
			? asChildElement.props.children !== undefined &&
				asChildElement.props.children !== null
			: children !== undefined && children !== null,
		variant: variant !== undefined,
	});
	const sessionLink = resolvePrivacyChoicesLink(session, fallbackLink);
	if (!sessionLink) {
		return null;
	}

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

	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="open-consent-dialog"
			asChild={asChild}
			noStyle={noStyle}
			data-testid="privacy-choices-link"
			{...props}
		>
			{buttonContent}
		</ConsentButton>
	);
});

PrivacyChoicesLink.displayName = 'PrivacyChoicesLink';
