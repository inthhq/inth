import type { PolicyRight } from '@inth/sdk/schema/types';
import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';
import styles from '@inth/sdk/ui/styles/components/consent-banner';
import { forwardRef as createForwardRef, isValidElement, useRef } from 'react';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';

import { useConsentLabels } from '~/component-hooks/use-consent-labels';
import { useHeadlessConsentUI } from '~/component-hooks/use-headless-consent-ui';
import {
	composeRefs,
	useComposedRefs,
} from '~/components/shared/libs/compose-refs';
import { Slot } from '~/components/shared/libs/slot';
import * as RadixSwitch from '~/components/shared/ui/switch';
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
	return (
		<Box
			ref={ref as Ref<HTMLDivElement>}
			baseClassName={styles.title}
			data-testid="consent-banner-title"
			slotKey="banner.title"
			{...props}
			asChild
		>
			{asChild && isValidElement(children) ? (
				children
			) : (
				<h2>{children ?? title}</h2>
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
		const context = 'banner';
		const descriptionProps = mergeSlotProps(
			components?.description?.[context],
			{
				baseClassName: styles.description,
				className,
				'data-context': context,
				'data-testid': 'consent-banner-description',
				noStyle: noStyle ?? contextNoStyle,
				style,
				...props,
			}
		);

		if (asChild && isValidElement(children)) {
			return (
				<Slot
					ref={ref as Ref<HTMLDivElement>}
					{...descriptionProps}
				>
					{children}
				</Slot>
			);
		}

		return (
			<div
				ref={ref as Ref<HTMLDivElement>}
				{...descriptionProps}
			>
				{children ?? description}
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
	 * wording and ignores `children`.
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
		const { uiSource } = useConsentTracking();
		const entry = session?.envelope?.controls.find((c) => c.id === control);
		const composedRef = useComposedRefs(
			ref as Ref<HTMLButtonElement>,
			entry ? session?.bind(entry.id) : undefined
		);
		const groupEntry = session?.rightEntries.find(
			(e) => e.control.id === control && e.right === controlRight
		);
		let label = entry
			? session?.text.label(entry)
			: labels.preferenceControls[right];
		if (groupEntry) {
			({ label } = groupEntry);
		}
		const mergedProps = mergeSlotProps(
			getSlotProps(components, 'banner.rightLink'),
			{
				baseClassName: styles.rightLink,
				className,
				noStyle: noStyle ?? contextNoStyle,
				style,
			}
		);
		const onBanner = uiSource === 'banner';
		const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			if (!(session && entry)) {
				setActiveUI('dialog');
			} else if (entry.kind === 'right-link') {
				session.pressRight(
					entry.id,
					onBanner ? 'banner' : 'dialog',
					controlRight
				);
			} else if (entry.kind === 'close') {
				session.close();
			} else {
				session.press(entry.id, { source: onBanner ? 'banner' : 'dialog' });
			}
		};
		const Comp = asChild ? Slot : 'button';
		return (
			<Comp
				ref={composedRef}
				type={asChild ? undefined : 'button'}
				{...mergedProps}
				data-action="right"
				data-right={right}
				data-inth-control={entry?.id}
				data-inth-rights={policy.rights.join(' ')}
				data-testid={`consent-banner-right-link-${entry?.id ?? right}`}
				onClick={handleClick}
				{...props}
			>
				{entry?.locked && !asChild ? label : (children ?? label)}
			</Comp>
		);
	}
);

ConsentBannerRightLink.displayName = CONSENT_BANNER_RIGHT_LINK_NAME;

/**
 * The envelope's links on a surface (impl/sdk.md §4.2), composed from the
 * right-link part: right links with their status, the notice at collection,
 * the signal status line, first-layer objection switches and the close
 * control on the banner, and the two-step lift confirmation in settings.
 */
const ConsentSessionLinks = createForwardRef<
	HTMLDivElement,
	Omit<BoxProps, 'slotKey'> & { layer: 'first' | 'persistent' | 'settings' }
	// oxlint-disable-next-line max-lines-per-function, complexity -- One list of the envelope's link kinds.
>(({ layer, ...props }, ref) => {
	const session = useSessionSurface();
	const links = session?.links;
	if (!(session && links)) {
		return null;
	}
	const { text } = session;
	const source = layer === 'settings' ? 'dialog' : 'banner';
	let rights: readonly {
		control: (typeof links.rights)[number];
		right?: string;
	}[] = session.rightEntries.map((e) => ({
		control: e.control,
		right: e.right,
	}));
	if (layer === 'first') {
		rights = links.rights
			.filter(
				(c) => c.layer === 'first' || session.persistent.rights.includes(c)
			)
			.map((control) => ({ control }));
	} else if (layer === 'persistent') {
		rights = session.persistent.rights.map((control) => ({ control }));
	}
	const nac = links.noticeAtCollection;
	const objections =
		layer === 'first'
			? links.objections.filter((c) => c.layer === 'first')
			: [];
	const close = layer === 'first' ? links.close : undefined;
	const delivers =
		layer === 'first'
			? session.deliveries.firstLayer
			: session.deliveries.persistent;
	const status = links.signalStatus;
	const confirm = layer === 'settings' ? session.confirm : null;
	if (
		rights.length + objections.length === 0 &&
		!(nac || close || status || confirm)
	) {
		return null;
	}
	return (
		<Box
			ref={composeRefs(ref, session.deliver(layer, delivers))}
			baseClassName={styles.rights}
			data-testid={`consent-${source}-links`}
			slotKey="banner.rights"
			{...props}
		>
			{rights.map(({ control: c, right }) => {
				const exercised = right
					? (c.exercised?.includes(right) ?? false)
					: (c.exercised?.length ?? 0) > 0;
				return (
					<span key={`${c.id}:${right ?? ''}`}>
						<ConsentBannerRightLink
							control={c.id}
							controlRight={right}
						/>
						{exercised ? (
							<output data-testid={`consent-control-status-${c.id}`}>
								{' '}
								{session.exercisedText}
							</output>
						) : null}
						{exercised && layer === 'settings' ? (
							<button
								type="button"
								data-testid={`consent-control-lift-${right ?? c.id}`}
								onClick={() => session.lift(c.id, right)}
							>
								{session.liftText}
							</button>
						) : null}
					</span>
				);
			})}
			{nac ? (
				<ConsentBannerRightLink
					control={nac.id}
					asChild
				>
					<a href={session.noticeHref}>{text.label(nac)}</a>
				</ConsentBannerRightLink>
			) : null}
			{status ? (
				<output
					ref={session.bind(status.id)}
					data-inth-control={status.id}
					data-testid="consent-control-signal-status"
				>
					{text.label(status)}
				</output>
			) : null}
			{objections.map((c) => (
				<RadixSwitch.Root
					key={c.id}
					ref={session.bind(c.id)}
					aria-label={text.label(c)}
					checked={c.value === true}
					data-inth-control={c.id}
					onCheckedChange={(value: boolean) =>
						session.press(c.id, { source, value })
					}
					size="small"
				/>
			))}
			{close ? <ConsentBannerRightLink control={close.id} /> : null}
			{confirm ? (
				<output
					role="alert"
					data-testid="consent-widget-confirm-lift"
				>
					{text.slot('confirm.lift')?.text ??
						'Confirm that you want to allow this again. '}
					<button
						type="button"
						onClick={() =>
							session.press(confirm, { lift: true, source: 'dialog' })
						}
					>
						{text.slot('confirm.lift.yes')?.text ?? 'Confirm'}
					</button>
					<button
						type="button"
						onClick={() => session.cancelConfirm()}
					>
						{text.slot('close')?.text ?? 'Cancel'}
					</button>
				</output>
			) : null}
		</Box>
	);
});

ConsentSessionLinks.displayName = 'ConsentSessionLinks';

/** After the first layer is answered the banner keeps only the persistent links (§4.2). */
const sessionLayer = (
	uiSource: string | undefined,
	firstShown: boolean
): 'first' | 'persistent' | 'settings' => {
	if (uiSource !== 'banner') {
		return 'settings';
	}
	return firstShown ? 'first' : 'persistent';
};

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
			<ConsentSessionLinks
				ref={ref}
				layer={sessionLayer(uiSource, session.first !== null)}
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
