'use client';

import type { PolicyRight } from '@inth/sdk/schema/types';
import { activateOptOutLink } from '@inth/sdk/surface-actions';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import {
	cloneElement,
	forwardRef as createForwardRef,
	isValidElement,
} from 'react';
import type { MouseEvent, ReactElement, ReactNode, Ref } from 'react';

import { useTranslations } from '~/component-hooks/use-translations';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import type { ConsentButtonProps } from '~/components/shared/primitives/consent-button.model';
import { OptOutIcon } from '~/components/shared/ui/opt-out-icon';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { packChildren } from '~/context/session-text';
import {
	useHasConsentPreferences,
	usePolicyRule,
	useResolvedPresentation,
} from '~/hooks';
import { useTheme } from '~/hooks/use-theme';
import { useKernel } from '~/use-kernel';

/**
 * Inline trigger for opening the consent dialog or exercising the opt-out
 * right from places like site footers.
 *
 * @remarks
 * Renders an unstyled button by default so site styles can define the visual
 * appearance. When `right="opt-out"` is set under an opt-out policy, the
 * action follows the resolved `presentation.optOutLink` title: `'do-not-sell'`
 * records an opt-out in one click and opens the confirmation view, while
 * `'privacy-choices'` and `'california-privacy-choices'` open the preference
 * center without recording an opt-out. Under other models it opens the
 * preference center.
 */
export interface ConsentDialogLinkProps extends Omit<
	ConsentButtonProps,
	'children'
> {
	/**
	 * Custom trigger content, for example "Your privacy settings" or "Manage
	 * preferences". When `right="opt-out"` is set and omitted, defaults to the
	 * resolved opt-out link title.
	 */
	children?: ReactNode;
	/**
	 * Persistent right this link exercises. Set to `'opt-out'` for a
	 * "Do Not Sell or Share" or "Your Privacy Choices" footer link.
	 */
	right?: Exclude<PolicyRight, 'disclosure'>;
}

/**
 * Contract 2: the opt-out right link this footer link stands for, which
 * the session presses like the required link (its restrictions are the
 * record).
 */
const sessionOptOutRight = (session: SessionSurface) =>
	session.persistent.rights[0] ??
	session.envelope?.controls.find((control) => control.kind === 'right-link');

/**
 * What the link does: under a contract-2 session its settings decide
 * whether it shows, and `right="opt-out"` presses the session's right.
 */
const linkTarget = function linkTarget(
	session: SessionSurface | null,
	hasConsentUI: boolean,
	right: ConsentDialogLinkProps['right']
): {
	hidden: boolean;
	sessionRight: SurfaceControl | undefined;
	optOut: boolean;
} {
	if (!session) {
		return {
			hidden: !hasConsentUI,
			optOut: right === 'opt-out',
			sessionRight: undefined,
		};
	}
	return {
		hidden: !(hasConsentUI || session.settings),
		optOut: false,
		sessionRight: right === 'opt-out' ? sessionOptOutRight(session) : undefined,
	};
};

/**
 * Contract 2: `right="opt-out"` presses the envelope's opt-out right link
 * through the session (`widget` source), with the pack's label and the
 * CPPA icon where the pack asks for it.
 */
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
				session.text.label(control),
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
	const kernel = useKernel();
	const policy = usePolicyRule();
	const hasConsentUI = useHasConsentPreferences();
	const translations = useTranslations();
	const presentation = useResolvedPresentation();
	const { noStyle: themeNoStyle } = useTheme();
	// Contract 2: the session's settings decide; its restrictions, not
	// `snapshot.optOut`, are the opt-out record.
	const session = useSessionSurface();

	const target = linkTarget(session, hasConsentUI, right);
	if (target.hidden) {
		// Nothing to open: without a policy, or under a `none` rule with no
		// rights, the preference center renders nothing.
		return null;
	}

	const { sessionRight } = target;
	if (session && sessionRight) {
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
	// Contract 2: no session right to press here, so it opens settings
	// under the pack's `settingsLink.label`.
	if (session) {
		return (
			<ConsentButton
				ref={ref as Ref<HTMLButtonElement>}
				action="open-consent-dialog"
				asChild={asChild}
				noStyle={noStyle}
				performDefaultAction
				data-testid="consent-dialog-link"
				data-inth-rights={policy.rights.join(' ')}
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
	}
	const isOptOut = target.optOut;
	const optOutLink = isOptOut
		? resolveOptOutLink(translations, presentation?.optOutLink)
		: null;
	const showOptOutIcon = optOutLink?.variant === 'privacy-choices';
	const defaultLabel = optOutLink
		? optOutLink.label
		: translations.consentManagerDialog.title;
	const icon = showOptOutIcon ? (
		<OptOutIcon
			className={themeNoStyle ? undefined : legalLinkStyles.optOutIcon}
			sized={!themeNoStyle}
		/>
	) : null;

	const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
		onClick?.(event);
		if (optOutLink && !event.defaultPrevented) {
			void activateOptOutLink(kernel, optOutLink.variant);
		}
	};

	let buttonContent: ReactNode = children ?? defaultLabel;
	if (asChild && icon && isValidElement<{ children?: ReactNode }>(children)) {
		// oxlint-disable-next-line react/no-clone-element -- Injects the mandated CPPA icon into an asChild Privacy Choices element so it cannot render without it.
		buttonContent = cloneElement(
			children as ReactElement<{ children?: ReactNode }>,
			undefined,
			icon,
			children.props.children
		);
	} else if (icon) {
		buttonContent = (
			<>
				{icon}
				{children ?? defaultLabel}
			</>
		);
	}

	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action={isOptOut ? 'custom-consent' : 'open-consent-dialog'}
			asChild={asChild}
			noStyle={noStyle}
			performDefaultAction={!isOptOut}
			data-testid="consent-dialog-link"
			data-inth-rights={policy.rights.join(' ')}
			data-right={right}
			data-opt-out-variant={optOutLink?.variant}
			onClick={handleClick}
			{...props}
		>
			{buttonContent}
		</ConsentButton>
	);
});

ConsentDialogLink.displayName = 'ConsentDialogLink';
