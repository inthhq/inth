'use client';

import type { OptOutLinkVariant } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { warnIgnoredPrivacyChoicesLinkProps } from '@inth/sdk/ui/utils/privacy-choices-link-warning';
import {
	createElement,
	forwardRef as createForwardRef,
	Fragment,
	isValidElement,
} from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';

import { ConsentButton } from '~/components/shared/primitives/consent-button';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { useTheme } from '~/hooks/use-theme';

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

const sessionPrivacyChoicesLink = function sessionPrivacyChoicesLink(
	session: SessionSurface
): { icon: boolean; label: string } | null {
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
	return marked
		? { icon: true, label: session.text.persistentLinkLabel(marked) }
		: { icon: false, label: session.text.ui('link.privacy-choices') };
};

export const PrivacyChoicesLink = createForwardRef<
	HTMLButtonElement,
	PrivacyChoicesLinkProps
>(({ children, noStyle = true, variant, asChild, ...props }, ref) => {
	const { noStyle: themeNoStyle } = useTheme();
	const session = useSessionSurface();

	if (!session) {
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
	const sessionLink = sessionPrivacyChoicesLink(session);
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
			icon,
			sessionLink.label
		);
	} else if (icon) {
		buttonContent = createElement(Fragment, null, icon, sessionLink.label);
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
