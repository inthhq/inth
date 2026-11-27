'use client';

import type { OptOutLinkVariant } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { forwardRef as createForwardRef } from 'react';
import type { ReactNode, Ref } from 'react';

import { ConsentButton } from '~/components/shared/primitives/consent-button';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { ignoreHostText, packChildren } from '~/context/session-text';
import { useTheme } from '~/hooks/use-theme';

/**
 * Footer link for privacy choices and US state opt-out regions that opens the
 * preference center, driven by the policies session's envelope.
 */
export interface PrivacyChoicesLinkProps extends Omit<
	ConsentButtonProps,
	'children' | 'variant'
> {
	children?: ReactNode;
	/**
	 * Ignored on the policies session: the resolved policy's wording and icon
	 * decide the link presentation.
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
		? { icon: true, label: session.text.label(marked) }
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
	ignoreHostText('PrivacyChoicesLink', { variant });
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

	const buttonContent = packChildren(
		'PrivacyChoicesLink',
		children,
		asChild,
		sessionLink.label,
		icon
	);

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
