'use client';

import type { PolicyRight } from '@inth/sdk/schema/types';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { forwardRef as createForwardRef } from 'react';
import type { MouseEvent, ReactNode, Ref } from 'react';

import { ConsentButton } from '~/components/shared/primitives/consent-button';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { packChildren } from '~/context/session-text';
import { useHasConsentPreferences } from '~/hooks';
import { useTheme } from '~/hooks/use-theme';

/**
 * Inline trigger for opening the consent dialog or exercising an opt-out
 * right from places like site footers, driven by the policies session.
 */
export interface ConsentDialogLinkProps extends Omit<
	ConsentButtonProps,
	'children'
> {
	children?: ReactNode;
	/**
	 * Persistent right this link exercises. Set to `'opt-out'` for a
	 * "Do Not Sell or Share" or "Your Privacy Choices" footer link.
	 */
	right?: Exclude<PolicyRight, 'disclosure'>;
}

const sessionOptOutRight = (session: SessionSurface) =>
	session.persistent.rights[0] ??
	session.envelope?.controls.find((control) => control.kind === 'right-link');

const SessionOptOutLink = createForwardRef<
	HTMLButtonElement,
	Omit<ConsentDialogLinkProps, 'right'> & {
		session: SessionSurface;
		control: SurfaceControl;
		iconStyled: boolean;
	}
>(
	(
		{ session, control, iconStyled, children, onClick, asChild, ...props },
		ref
	) => (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="custom-consent"
			performDefaultAction={false}
			data-testid="consent-dialog-link"
			data-right="opt-out"
			onClick={(event: MouseEvent<HTMLButtonElement>) => {
				onClick?.(event);
				if (!event.defaultPrevented) {
					session.persistent.actions.pressRight(control.id, session.host);
				}
			}}
			asChild={asChild}
			{...props}
		>
			{packChildren(
				'ConsentDialogLink',
				children,
				asChild,
				session.text.persistentLinkLabel(control),
				control.icon === OPT_OUT_ICON_KIND ? (
					<OptOutIcon
						className={iconStyled ? legalLinkStyles.optOutIcon : undefined}
						sized={iconStyled}
					/>
				) : null
			)}
		</ConsentButton>
	)
);

SessionOptOutLink.displayName = 'SessionOptOutLink';

export const ConsentDialogLink = createForwardRef<
	HTMLButtonElement,
	ConsentDialogLinkProps
>(({ children, noStyle = true, right, onClick, asChild, ...props }, ref) => {
	const hasConsentUI = useHasConsentPreferences();
	const { noStyle: themeNoStyle } = useTheme();
	const session = useSessionSurface();

	if (!session || !(hasConsentUI || session.settings)) {
		return null;
	}

	const sessionRight =
		right === 'opt-out' ? sessionOptOutRight(session) : undefined;
	if (sessionRight) {
		return (
			<SessionOptOutLink
				ref={ref}
				session={session}
				control={sessionRight}
				asChild={asChild}
				noStyle={noStyle}
				iconStyled={!themeNoStyle}
				onClick={onClick}
				{...props}
			>
				{children}
			</SessionOptOutLink>
		);
	}

	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="open-consent-dialog"
			asChild={asChild}
			noStyle={noStyle}
			performDefaultAction
			data-testid="consent-dialog-link"
			data-right={right}
			onClick={onClick}
			{...props}
		>
			{packChildren(
				'ConsentDialogLink',
				children,
				asChild,
				session.text.ui('settingsLink.label')
			)}
		</ConsentButton>
	);
});

ConsentDialogLink.displayName = 'ConsentDialogLink';
