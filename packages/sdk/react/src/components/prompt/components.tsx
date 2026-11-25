import type { PolicyRight } from '@inth/sdk/schema/types';
import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';
import styles from '@inth/sdk/ui/styles/components/consent-banner';
import {
	forwardRef as createForwardRef,
	isValidElement,
	useMemo,
	useRef,
} from 'react';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';

import { useConsentLabels } from '~/component-hooks/use-consent-labels';
import { useHeadlessConsentUI } from '~/component-hooks/use-headless-consent-ui';
import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { Slot } from '~/components/shared/libs/slot';
import { useConsentTracking } from '~/context/consent-tracking-context';
import { useSessionSurface } from '~/context/session-surface-context';
import { usePolicyRule, useSetActiveUI } from '~/hooks';
import { useFocusTrap } from '~/hooks/use-focus-trap';
import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/ui-config-context';
import { getSlotProps, mergeSlotProps } from '~/utils/merge-slot-props';

import { Box } from '../shared/primitives/box';
import type { BoxProps } from '../shared/primitives/box';
import { ConsentButton } from '../shared/primitives/button';
import type { ConsentButtonProps } from '../shared/primitives/button.types';
import type { InlineLegalLinksProps } from '../shared/primitives/legal-links';
import { InlineLegalLinks } from '../shared/primitives/legal-links';
import { useConsentBannerSurface } from './surface-context';
import { useBannerCopy } from './use-banner-copy';

const CONSENT_BANNER_TITLE_NAME = 'ConsentBannerTitle';
const CONSENT_BANNER_DESCRIPTION_NAME = 'ConsentBannerDescription';
const CONSENT_BANNER_FOOTER_NAME = 'ConsentBannerFooter';
const CONSENT_BANNER_CARD_NAME = 'ConsentBannerCard';
const CONSENT_BANNER_HEADER_NAME = 'ConsentBannerHeader';
const CONSENT_BANNER_FOOTER_SUB_GROUP_NAME = 'ConsentBannerFooterSubGroup';
const CONSENT_BANNER_REJECT_BUTTON_NAME = 'ConsentBannerRejectButton';
const CONSENT_BANNER_CUSTOMIZE_BUTTON_NAME = 'ConsentBannerCustomizeButton';
const CONSENT_BANNER_ACCEPT_BUTTON_NAME = 'ConsentBannerAcceptButton';
const CONSENT_BANNER_DISMISS_BUTTON_NAME = 'ConsentBannerDismissButton';
const CONSENT_BANNER_RIGHTS_NAME = 'ConsentBannerRights';
const CONSENT_BANNER_RIGHT_LINK_NAME = 'ConsentBannerRightLink';

/** Rights the banner can expose as links. `disclosure` is carried by legal links. */
export type ConsentBannerRight = Exclude<PolicyRight, 'disclosure'>;

/**
 * Title component for the consent banner.
 *
 * @remarks
 * Renders an `h2`. With `asChild`, the child element, such as an `h1`,
 * takes its place and receives the title's class and attributes.
 *
 * @example
 * ```tsx
 * <ConsentBannerTitle>
 *   Cookie Preferences
 * </ConsentBannerTitle>
 *
 * <ConsentBannerTitle asChild>
 *   <h1>Cookie Preferences</h1>
 * </ConsentBannerTitle>
 * ```
 */
const ConsentBannerTitle = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'>
>(({ children, asChild, ...props }, ref) => {
	const { title } = useBannerCopy();
	const session = useSessionSurface();
	const text = session?.parts.bannerText(session, 'title', children);
	const own = text ? text.content : children;
	return (
		<Box
			ref={ref as Ref<HTMLDivElement>}
			baseClassName={styles.title}
			data-testid="consent-banner-title"
			slotKey="banner.title"
			{...props}
			asChild
		>
			{asChild && isValidElement(own) ? (
				own
			) : (
				<h2
					lang={text?.lang}
					dir={text?.dir}
				>
					{own ?? title}
				</h2>
			)}
		</Box>
	);
});

ConsentBannerTitle.displayName = CONSENT_BANNER_TITLE_NAME;

/**
 * Description component for the consent banner.
 *
 * @remarks
 * Can include legal links inline with the description.
 *
 * @example
 * ```tsx
 * <ConsentBannerDescription>
 *   We use cookies to enhance your browsing experience and analyze our traffic.
 * </ConsentBannerDescription>
 * ```
 */
const ConsentBannerDescription = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'> & {
		legalLinks?: InlineLegalLinksProps['links'];
	}
>(
	(
		{ children, legalLinks, asChild, className, style, noStyle, ...props },
		ref
	) => {
		const { description } = useBannerCopy();
		const { components } = useUIConfig();
		const { noStyle: contextNoStyle } = useTheme();
		const session = useSessionSurface();
		const text = session?.parts.bannerText(session, 'body', children);
		const own = text ? text.content : children;
		// Contract 2: the first layer's notice text is what delivers its notice (§4.6).
		const carrierRef = session?.carrierRef;
		const carries = Boolean(session?.banner?.body);
		// Children in place of unlocked pack text are code text: they deliver nothing (§10.10).
		const code =
			children !== undefined && session?.banner?.body?.locked !== true;
		const firstLayerRef = useMemo(
			() => (carries ? carrierRef?.('firstLayer', code) : undefined),
			[carrierRef, carries, code]
		);
		const composedRef = useComposedRefs(
			ref as Ref<HTMLDivElement>,
			firstLayerRef
		);
		const context = 'banner';
		const descriptionProps = mergeSlotProps(
			components?.description?.[context],
			{
				baseClassName: styles.description,
				className,
				'data-context': context,
				'data-inth-carrier': carries ? 'firstLayer' : undefined,
				'data-testid': 'consent-banner-description',
				dir: text?.dir,
				lang: text?.lang,
				noStyle: noStyle ?? contextNoStyle,
				style,
				...props,
			}
		);

		if (asChild && isValidElement(own)) {
			return (
				<Slot
					ref={composedRef}
					{...descriptionProps}
				>
					{own}
				</Slot>
			);
		}

		return (
			<div
				ref={composedRef}
				{...descriptionProps}
			>
				{own ?? description}
				<InlineLegalLinks
					links={legalLinks}
					context="banner"
					testIdPrefix="consent-banner-legal-link"
				/>
			</div>
		);
	}
);

ConsentBannerDescription.displayName = CONSENT_BANNER_DESCRIPTION_NAME;

/**
 * Footer component for the consent banner.
 *
 * @example
 * ```tsx
 * <ConsentBannerFooter>
 *   <ConsentBannerRejectButton>Reject All</ConsentBannerRejectButton>
 *   <ConsentBannerAcceptButton>Accept All</ConsentBannerAcceptButton>
 * </ConsentBannerFooter>
 * ```
 */
const ConsentBannerFooter = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'>
>(({ children, className, style, ...props }, ref) => {
	const { components } = useUIConfig();
	const { noStyle } = useTheme();
	const actionProps = mergeSlotProps(components?.banner?.actions, {
		baseClassName: className,
		noStyle,
		style,
		...props,
	});

	return (
		<Box
			ref={ref as Ref<HTMLDivElement>}
			baseClassName={styles.footer}
			data-testid="consent-banner-footer"
			slotKey="banner.footer"
			{...actionProps}
		>
			{children}
		</Box>
	);
});

ConsentBannerFooter.displayName = CONSENT_BANNER_FOOTER_NAME;

/**
 * Card component for the consent banner.
 *
 * @example
 * ```tsx
 * <ConsentBannerCard>
 *   <ConsentBannerHeader>
 *     <ConsentBannerTitle>Cookie Notice</ConsentBannerTitle>
 *   </ConsentBannerHeader>
 * </ConsentBannerCard>
 * ```
 */
const ConsentBannerCard = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'>
>(({ children, ...props }, ref) => {
	const { blocking } = useConsentBannerSurface();
	const { title } = useBannerCopy();
	// The trap reads its own ref; the caller's ref, object or callback, is
	// filled alongside it.
	const cardRef = useRef<HTMLDivElement>(null);
	const composedRef = useComposedRefs(cardRef, ref);

	// A blocking surface traps focus and announces as a modal dialog. A
	// non-blocking surface is a labelled region that never steals focus.
	const shouldTrapFocus = blocking;
	useFocusTrap(shouldTrapFocus, cardRef);

	return (
		<Box
			ref={composedRef}
			tabIndex={-1}
			baseClassName={styles.card}
			data-testid="consent-banner-card"
			slotKey="banner.card"
			aria-label={props['aria-label'] || title}
			aria-modal={blocking ? 'true' : undefined}
			role={blocking ? 'dialog' : 'region'}
			{...props}
		>
			{children}
		</Box>
	);
});

ConsentBannerCard.displayName = CONSENT_BANNER_CARD_NAME;

/**
 * Header component for the consent banner.
 *
 * @remarks
 * Contains the title and description sections.
 */
const ConsentBannerHeader = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'>
>(({ children, ...props }, ref) => (
	<Box
		ref={ref as Ref<HTMLDivElement>}
		baseClassName={styles.header}
		data-testid="consent-banner-header"
		slotKey="banner.header"
		{...props}
	>
		{children}
	</Box>
));

ConsentBannerHeader.displayName = CONSENT_BANNER_HEADER_NAME;

/**
 * Footer sub-group component for organizing related actions.
 *
 * @remarks
 * Groups related buttons or controls in the footer.
 */
const ConsentBannerFooterSubGroup = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'>
>(({ children, ...props }, ref) => (
	<Box
		ref={ref as Ref<HTMLDivElement>}
		baseClassName={actionStyles.actionGroup}
		data-testid="consent-banner-footer-sub-group"
		slotKey="banner.actionGroup"
		{...props}
	>
		{children}
	</Box>
));

ConsentBannerFooterSubGroup.displayName = CONSENT_BANNER_FOOTER_SUB_GROUP_NAME;

/**
 * Button to reject all non-essential cookies.
 *
 * @example
 * ```tsx
 * <ConsentBannerRejectButton>
 *   Reject All Cookies
 * </ConsentBannerRejectButton>
 * ```
 */
const ConsentBannerRejectButton = createForwardRef<
	HTMLButtonElement,
	ConsentButtonProps
>(({ children, ...props }, ref) => {
	const labels = useConsentLabels();
	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="reject-consent"
			consentAction="reject"
			data-testid="consent-banner-reject-button"
			closeConsentBanner
			{...props}
		>
			{children ?? labels.actions.reject}
		</ConsentButton>
	);
});

ConsentBannerRejectButton.displayName = CONSENT_BANNER_REJECT_BUTTON_NAME;

/**
 * Button to open detailed consent preferences.
 *
 * @remarks
 * Opens the detailed consent management interface.
 */
const ConsentBannerCustomizeButton = createForwardRef<
	HTMLButtonElement,
	ConsentButtonProps
>(({ children, ...props }, ref) => {
	const labels = useConsentLabels();
	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="open-consent-dialog"
			consentAction="customize"
			data-testid="consent-banner-customize-button"
			{...props}
		>
			{children ?? labels.actions.customize}
		</ConsentButton>
	);
});

ConsentBannerCustomizeButton.displayName = CONSENT_BANNER_CUSTOMIZE_BUTTON_NAME;

/**
 * Button to accept all cookies.
 *
 * @example
 * ```tsx
 * <ConsentBannerAcceptButton>
 *   Accept All Cookies
 * </ConsentBannerAcceptButton>
 * ```
 */
const ConsentBannerAcceptButton = createForwardRef<
	HTMLButtonElement,
	ConsentButtonProps
>(({ children, ...props }, ref) => {
	const labels = useConsentLabels();
	const { noStyle } = useTheme();
	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="accept-consent"
			consentAction="accept"
			data-testid="consent-banner-accept-button"
			closeConsentBanner
			noStyle={noStyle}
			{...props}
		>
			{children ?? labels.actions.accept}
		</ConsentButton>
	);
});

ConsentBannerAcceptButton.displayName = CONSENT_BANNER_ACCEPT_BUTTON_NAME;

/**
 * Button that acknowledges a notice prompt.
 *
 * @remarks
 * Records a notice dismissal without recording a category choice, so no
 * choice callbacks fire. Only rendered when the active policy requires a
 * notice. Uses `common.acknowledge`, with `common.dismiss` as a fallback.
 * Children or `dismissButtonText` override the label.
 * Themed through `theme.consentActions.dismiss`.
 *
 * @example
 * ```tsx
 * <ConsentBannerDismissButton>
 *   Got it
 * </ConsentBannerDismissButton>
 * ```
 */
const ConsentBannerDismissButton = createForwardRef<
	HTMLButtonElement,
	ConsentButtonProps
>(({ children, ...props }, ref) => {
	const labels = useConsentLabels();
	const { noStyle } = useTheme();
	return (
		<ConsentButton
			ref={ref as Ref<HTMLButtonElement>}
			action="dismiss-notice"
			consentAction="dismiss"
			data-action="dismiss"
			data-testid="consent-banner-dismiss-button"
			noStyle={noStyle}
			{...props}
		>
			{children ?? labels.actions.dismiss}
		</ConsentButton>
	);
});

ConsentBannerDismissButton.displayName = CONSENT_BANNER_DISMISS_BUTTON_NAME;

/**
 * Props for {@link ConsentBannerRightLink}.
 * @public
 */
export interface ConsentBannerRightLinkProps extends Omit<
	ButtonHTMLAttributes<HTMLButtonElement>,
	'children' | 'type'
> {
	/** Which persistent right the control keeps reachable. */
	right?: ConsentBannerRight;
	/**
	 * Contract 2: the envelope control this link presses, such as a
	 * `right-link`. A locked control's label comes from the session's
	 * wording; `children` and `aria-label` cannot replace it.
	 */
	control?: string;
	/** Contract 2: one right of the control's alternative group, as settings list them. */
	controlRight?: string;
	/** Custom label. Defaults to the `rights` translation for `right`. */
	children?: ReactNode;
	/** Render the child element instead of a button, keeping the behavior. */
	asChild?: boolean;
	/** Skip the banner stylesheet for this control. */
	noStyle?: boolean;
}

/**
 * Underlined text control that keeps a persistent right reachable from the
 * banner.
 *
 * @remarks
 * Opens the preference center, where the subject can opt out or change
 * category preferences. Renders as plain underlined text through the
 * `rightLink` class and the `banner.rightLink` slot so the primary action
 * beside it keeps the emphasis. The label comes from the `rights`
 * translations and children override it. Carries `data-action="right"`,
 * `data-right`, and `data-inth-rights` for styling hooks. With `asChild`
 * the child element, such as a link to a dedicated opt-out page, receives
 * the same class, attributes, and click handling.
 *
 * @example
 * ```tsx
 * <ConsentBannerRightLink right="opt-out" />
 * ```
 */
const ConsentBannerRightLink = createForwardRef<
	HTMLButtonElement,
	ConsentBannerRightLinkProps
>(
	(
		{
			right = 'opt-out',
			control,
			controlRight,
			children,
			asChild,
			className,
			style,
			noStyle,
			onClick,
			...props
		},
		ref
	) => {
		const labels = useConsentLabels();
		const policy = usePolicyRule();
		const { components } = useUIConfig();
		const { noStyle: contextNoStyle } = useTheme();
		const setActiveUI = useSetActiveUI();
		const session = useSessionSurface();
		if (session && control !== undefined) {
			return (
				<session.parts.RightLink
					ref={ref}
					control={control}
					controlRight={controlRight}
					right={right}
					asChild={asChild}
					className={className}
					style={style}
					noStyle={noStyle}
					onClick={onClick}
					{...props}
				>
					{children}
				</session.parts.RightLink>
			);
		}
		const label = labels.preferenceControls[right];
		const mergedProps = mergeSlotProps(
			getSlotProps(components, 'banner.rightLink'),
			{
				baseClassName: styles.rightLink,
				className,
				noStyle: noStyle ?? contextNoStyle,
				style,
			}
		);
		const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
			onClick?.(event);
			if (!event.defaultPrevented) {
				setActiveUI('dialog');
			}
		};
		const Comp = asChild ? Slot : 'button';
		return (
			<Comp
				ref={ref as Ref<HTMLButtonElement>}
				type={asChild ? undefined : 'button'}
				{...mergedProps}
				data-action="right"
				data-right={right}
				data-inth-rights={policy.rights.join(' ')}
				data-testid={`consent-banner-right-link-${right}`}
				onClick={handleClick}
				{...props}
			>
				{children ?? label}
			</Comp>
		);
	}
);

ConsentBannerRightLink.displayName = CONSENT_BANNER_RIGHT_LINK_NAME;

/**
 * Props for {@link ConsentBannerRights}.
 * @public
 */
export interface ConsentBannerRightsProps extends Omit<BoxProps, 'slotKey'> {
	/**
	 * Additional preferences buttons to render. Defaults to the resolved
	 * presentation recommendation: a notice under an opt-out rule shows the
	 * opt-out control (which also keeps preferences reachable), and a choice
	 * prompt with customize shows nothing.
	 */
	rights?: readonly PolicyRight[];
}

/**
 * Group of additional buttons that open preferences.
 *
 * @remarks
 * Renders nothing when no additional preferences button is recommended. Children replace the default
 * controls; use {@link ConsentBannerRightLink} to keep the behavior.
 *
 * @example
 * ```tsx
 * <ConsentBannerRights />
 * ```
 */
const ConsentBannerRights = createForwardRef<
	HTMLDivElement,
	ConsentBannerRightsProps
>(({ rights, children, ...props }, ref) => {
	const { banner } = useHeadlessConsentUI();
	const session = useSessionSurface();
	const { uiSource } = useConsentTracking();
	const resolvedRights = (rights ?? banner.preferenceControls).filter(
		(right): right is ConsentBannerRight => right !== 'disclosure'
	);
	if (session && children === undefined) {
		return (
			<session.parts.Links
				ref={ref}
				layer={uiSource === 'banner' ? 'first' : 'settings'}
				{...props}
			/>
		);
	}
	if (children === undefined && resolvedRights.length === 0) {
		return null;
	}
	return (
		<Box
			ref={ref as Ref<HTMLDivElement>}
			baseClassName={styles.rights}
			data-testid="consent-banner-rights"
			slotKey="banner.rights"
			{...props}
		>
			{children ??
				resolvedRights.map((right) => (
					<ConsentBannerRightLink
						key={right}
						right={right}
					/>
				))}
		</Box>
	);
});

ConsentBannerRights.displayName = CONSENT_BANNER_RIGHTS_NAME;

const Title = ConsentBannerTitle;
const Description = ConsentBannerDescription;
const Footer = ConsentBannerFooter;
const FooterSubGroup = ConsentBannerFooterSubGroup;
const Card = ConsentBannerCard;
const Header = ConsentBannerHeader;
const RejectButton = ConsentBannerRejectButton;
const CustomizeButton = ConsentBannerCustomizeButton;
const AcceptButton = ConsentBannerAcceptButton;
const DismissButton = ConsentBannerDismissButton;
const Rights = ConsentBannerRights;
const RightLink = ConsentBannerRightLink;

export {
	AcceptButton,
	Card,
	ConsentBannerAcceptButton,
	ConsentBannerCard,
	ConsentBannerCustomizeButton,
	ConsentBannerDescription,
	ConsentBannerDismissButton,
	ConsentBannerFooter,
	ConsentBannerFooterSubGroup,
	ConsentBannerHeader,
	ConsentBannerRejectButton,
	ConsentBannerRightLink,
	ConsentBannerRights,
	ConsentBannerTitle,
	CustomizeButton,
	Description,
	DismissButton,
	Footer,
	FooterSubGroup,
	Header,
	RejectButton,
	RightLink,
	Rights,
	Title,
};
