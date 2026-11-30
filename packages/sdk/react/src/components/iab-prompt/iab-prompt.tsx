'use client';

import { resolveLayout } from '@inth/sdk/engine';
import type {
	ConsentContainer,
	ConsentEdgeStyle,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import type * as CoreTypes from '@inth/sdk/engine';
import {
	resolveIABBannerCopy,
	resolveIABDialogDisplayModel,
} from '@inth/sdk/iab/headless';
import type { HeadlessIABPreferenceTab } from '@inth/sdk/iab/headless';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { attachScrollFades } from '@inth/sdk/ui/primitives/surface';
import bannerPresentation from '@inth/sdk/ui/styles/components/consent-banner';
import cardPresentation from '@inth/sdk/ui/styles/components/consent-card';
import drawerPresentation from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand';
import * as iabFirstPaintSheet from '@inth/sdk/ui/styles/sheets/iab-first-paint';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import { getTextDirection, resolveBrandingTag } from '@inth/sdk/ui/utils';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { useTranslations } from '~/component-hooks/use-translations';
import { usePhoneLayout } from '~/components/parts/use-phone-layout';
import {
	SurfaceStyles,
	useSurfaceSheetsReady,
} from '~/components/shared/surface-styles';
import type { SurfaceStyleSheet } from '~/components/shared/surface-styles';
import { BrandMarkIcon } from '~/components/shared/ui/brand-mark-icon';
import * as Button from '~/components/shared/ui/button';
import { CloseIcon } from '~/components/shared/ui/close-icon';
import { ConsentTrackingContext } from '~/context/consent-tracking-context';
import { useSessionSurface } from '~/context/session-surface-context';
import { LocalThemeContext } from '~/context/theme-context';
import {
	useBranding,
	useResolvedPresentation,
	useTranslations as useKernelTranslations,
} from '~/hooks';
import { useComponentConfig } from '~/hooks/use-component-config';
import { useFocusBlocking } from '~/hooks/use-focus-blocking';
import { useFocusTrap } from '~/hooks/use-focus-trap';
import { useHeadlessIABConsentUI } from '~/hooks/use-headless-iab-consent-ui';
import { useIABConsentManager } from '~/hooks/use-iab-manager';
import { useIsHydrated } from '~/hooks/use-is-hydrated';
import { useLateEntry } from '~/hooks/use-late-entry';
import { useScrollLock } from '~/hooks/use-scroll-lock';
import { useTextDirection } from '~/hooks/use-text-direction';
import { useTheme } from '~/hooks/use-theme';
import { useKernel } from '~/use-kernel';
import { useKernelSelector } from '~/use-kernel-selector';
import { useUIConfig } from '~/use-ui-config';
import { inertProps } from '~/utils/inert-props';
import { mergeSlotProps } from '~/utils/merge-slot-props';
import { warmDialogChunk } from '~/warm-dialog-chunk';

import { useIABTranslations } from '../iab-panel/use-iab-translations';
import { useRegisterIABBannerHost } from './iab-banner-host';
import {
	buildProcessedVendors,
	buildPurposeNames,
	IABFoldingTabsBody,
} from './iab-folding-panel';

const DEFAULT_MODELS: CoreTypes.Model[] = ['iab'];

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const CONTAINER_RESOURCES = {
	banner: {
		presentation: bannerPresentation as Readonly<Record<string, string>>,
		sheets: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			bannerSheet,
			expandSheet,
			widgetSheet,
			iabFirstPaintSheet,
		] as readonly SurfaceStyleSheet[],
	},
	card: {
		presentation: cardPresentation as Readonly<Record<string, string>>,
		sheets: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			cardSheet,
			expandSheet,
			widgetSheet,
			iabFirstPaintSheet,
		] as readonly SurfaceStyleSheet[],
	},
	drawer: {
		presentation: drawerPresentation as Readonly<Record<string, string>>,
		sheets: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			drawerSheet,
			expandSheet,
			widgetSheet,
			iabFirstPaintSheet,
		] as readonly SurfaceStyleSheet[],
	},
} as const;

const isTcfPolicySnapshot = (snapshot: CoreTypes.ConsentSnapshot): boolean =>
	snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true;

/**
 * Props for the IABConsentBanner component.
 * @public
 */
export interface IABConsentBannerProps {
	/**
	 * When true, removes all default styling from the component.
	 * @default false
	 */
	noStyle?: boolean;

	/**
	 * When true, disables entrance/exit animations.
	 * @default false
	 */
	disableAnimation?: boolean;

	/**
	 * When true, locks page scroll when the banner is visible.
	 * @default false
	 */
	scrollLock?: boolean;

	/**
	 * When true, traps keyboard focus within the banner.
	 * @default false
	 */
	trapFocus?: boolean;

	/**
	 * Specifies which button should be highlighted as primary.
	 * @default 'customize'
	 */
	primaryButton?: 'reject' | 'accept' | 'customize';

	/**
	 * Hides the "Consent by" tag.
	 * @default false
	 */
	hideBranding?: boolean;

	/**
	 * Which consent models this banner responds to.
	 * @default ['iab']
	 */
	models?: CoreTypes.Model[];

	/**
	 * Override the UI source identifier sent with consent API calls.
	 * @default 'iab_banner'
	 */
	uiSource?: string;

	/**
	 * A Card, Banner or Drawer, and where it sits.
	 * Ignored when the policies session supplies its own container layout.
	 */
	container?: ConsentContainer;

	/**
	 * `inset` floats a Banner or Drawer off the viewport edges; `flush`
	 * pins it to them. A Card is always inset.
	 */
	edgeStyle?: ConsentEdgeStyle;

	/**
	 * Block the page until the visitor makes a choice: backdrop, scroll lock,
	 * focus trap and no outside dismissal.
	 */
	blockUntilChoice?: boolean;
}

const IABConsentTag = ({
	hideBranding,
	noStyle,
	className,
}: {
	hideBranding: boolean;
	noStyle?: boolean;
	className?: string;
}): ReactNode => {
	const branding = useBranding();
	const kernelTranslations = useKernelTranslations();
	const { common } = useTranslations();
	const { components } = useUIConfig();
	const isHydrated = useIsHydrated();
	if (hideBranding) {
		return null;
	}
	const tag = resolveBrandingTag({
		branding,
		hostname: isHydrated ? window.location.hostname : undefined,
		noStyle: true,
		styles: {},
		surface: 'iab-banner',
	});
	if (!tag) {
		return null;
	}
	const props = mergeSlotProps(components?.tag?.['iab-banner'], {
		baseClassName: [surfaceStyles.tag, className],
		noStyle,
	});
	const rawSecuredBy = (
		kernelTranslations?.translations as
			| { common?: { securedBy?: string } }
			| undefined
	)?.common?.securedBy;
	const tagDir = rawSecuredBy
		? getTextDirection(kernelTranslations?.language)
		: 'ltr';

	return (
		<a
			{...props}
			data-branding={tag.brand}
			data-testid="iab-consent-banner-branding"
			dir={tagDir}
			href={tag.href}
			rel="noreferrer"
			target="_blank"
		>
			<span>{rawSecuredBy ?? common?.securedBy ?? 'Consent by'}</span>
			<BrandMarkIcon
				className={cx(noStyle, surfaceStyles.tagMark)}
				mark={tag.brand === 'inth' ? 'inth' : 'c15t'}
			/>
			<span className={cx(noStyle, surfaceStyles.visuallyHidden)}>
				{tag.brand === 'inth' ? 'Inth' : 'c15t'}
			</span>
		</a>
	);
};

const useEscapeFold = ({
	active,
	allInOne,
	expandedInBanner,
	isReopened,
	onClose,
	onFold,
}: {
	active: boolean;
	allInOne: boolean;
	expandedInBanner: boolean;
	isReopened: boolean;
	onClose: () => void;
	onFold: () => void;
}) => {
	useEffect(() => {
		if (!active) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') {
				return;
			}
			if (isReopened) {
				onClose();
			} else if (expandedInBanner && !allInOne) {
				onFold();
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [active, allInOne, expandedInBanner, isReopened, onClose, onFold]);
};

type IABContainerType = keyof typeof CONTAINER_RESOURCES;

const resolveBaseBannerLayout = ({
	blockUntilChoice,
	container,
	edgeStyle,
	phone,
	policyBannerBlocking,
	presentation,
	sessionLayout,
}: {
	blockUntilChoice: boolean | undefined;
	container: ConsentContainer | undefined;
	edgeStyle: ConsentEdgeStyle | undefined;
	phone: boolean;
	policyBannerBlocking: boolean;
	presentation: ReturnType<typeof useResolvedPresentation>;
	sessionLayout: ReturnType<typeof useSessionSurface> extends infer S
		? S extends { layout: infer L }
			? L
			: null
		: null;
}): ResolvedConsentLayout & { type: IABContainerType } => {
	const hasExplicitContainer =
		container !== undefined || edgeStyle !== undefined;
	if (sessionLayout && !hasExplicitContainer) {
		const picked = phone ? sessionLayout.phone : sessionLayout.desktop;
		if (picked.type !== 'pill') {
			return picked as ResolvedConsentLayout & { type: IABContainerType };
		}
		return resolveLayout({
			blockUntilChoice: picked.blocking,
			container: {
				edge: picked.placement === 'pill-top' ? 'top' : 'bottom',
				type: 'banner',
			},
			edgeStyle: 'inset',
			model: 'iab',
			prompt: 'choice',
			viewport: phone ? 'phone' : 'desktop',
		}) as ResolvedConsentLayout & { type: IABContainerType };
	}
	return resolveLayout({
		blockUntilChoice:
			blockUntilChoice ??
			presentation?.prompt?.blockUntilChoice ??
			policyBannerBlocking,
		container: container ?? presentation?.prompt?.container,
		edgeStyle: edgeStyle ?? presentation?.prompt?.edgeStyle,
		model: 'iab',
		prompt: 'choice',
		viewport: phone ? 'phone' : 'desktop',
	}) as ResolvedConsentLayout & { type: IABContainerType };
};

const resolveBannerLayout = (
	input: Parameters<typeof resolveBaseBannerLayout>[0]
): ResolvedConsentLayout & { type: IABContainerType } => {
	const base = resolveBaseBannerLayout(input);
	const explicitPresentationBlocking =
		input.presentation?.prompt?.blockUntilChoice;
	let blocking: boolean;
	if (explicitPresentationBlocking === undefined) {
		blocking =
			input.blockUntilChoice === undefined
				? base.blocking || input.policyBannerBlocking
				: input.blockUntilChoice || base.placement === 'card-center';
	} else {
		blocking = explicitPresentationBlocking;
	}

	return blocking === base.blocking ? base : { ...base, blocking };
};

/**
 * IAB TCF 2.4 compliant folding consent surface.
 *
 * @remarks
 * Uses the same Card, Bar and Drawer shell as `ConsentBanner` and unfolds the
 * TCF 2.4 Purposes and Vendors preference centre in place. Reopening via
 * `<ConsentBannerTrigger />`, `<PrivacyChoicesLink />`, or `openDialog()`
 * reopens the same surface already expanded with a close control.
 *
 * @public
 */
// oxlint-disable-next-line complexity -- Surface coordinates layout, folding state, focus trapping and IAB disclosures.
export const IABConsentBanner: FC<IABConsentBannerProps> = ({
	noStyle: localNoStyle,
	disableAnimation: localDisableAnimation,
	scrollLock: localScrollLock,
	trapFocus: localTrapFocus,
	primaryButton = 'customize',
	hideBranding = false,
	models = DEFAULT_MODELS,
	uiSource = 'iab_banner',
	container,
	edgeStyle,
	blockUntilChoice,
}) => {
	const kernel = useKernel();
	useRegisterIABBannerHost(kernel);

	const iabT = useIABTranslations();
	const {
		activeUI,
		banner,
		closeUI,
		iab: iabState,
		performBannerAction,
		performDialogAction,
	} = useHeadlessIABConsentUI();

	const legacyBlocking = useFocusBlocking(
		'prompt',
		localScrollLock,
		localTrapFocus
	);
	const { policyBanner, language } = useIABConsentManager({
		prompt: { blockUntilChoice: blockUntilChoice ?? legacyBlocking },
	});
	const presentation = useResolvedPresentation();
	const session = useSessionSurface();
	const phone = usePhoneLayout();
	const { components } = useUIConfig();
	const { theme } = useTheme();
	const textDirection = useTextDirection(language ?? 'en');

	const layout = resolveBannerLayout({
		blockUntilChoice,
		container,
		edgeStyle,
		phone,
		policyBannerBlocking: policyBanner.blocking,
		presentation,
		sessionLayout: session?.layout ?? null,
	});

	const config = useComponentConfig({
		disableAnimation: localDisableAnimation,
		noStyle: localNoStyle,
		scrollLock: layout.blocking,
		trapFocus: layout.blocking,
	});

	const resources = CONTAINER_RESOURCES[layout.type];
	const sheetsReady = useSurfaceSheetsReady(resources.sheets, config.noStyle);

	const isTcfPolicy = useKernelSelector(isTcfPolicySnapshot);
	const asksAgain = iabState?.askAgain === true;
	const isChoiceFirstLayer = useKernelSelector(
		(snapshot) => snapshot.firstLayer === 'choice'
	);
	const modelMatches = isTcfPolicy && models.includes('iab');
	const isReopened = activeUI === 'dialog';
	const shouldShow =
		sheetsReady &&
		Boolean(iabState?.config.enabled) &&
		banner.isReady &&
		modelMatches &&
		((activeUI === 'banner' && (isChoiceFirstLayer || asksAgain)) ||
			isReopened);

	const lateEntry = useLateEntry(shouldShow) && !config.disableAnimation;
	const allInOne = layout.flow === 'all-in-one';

	const [expandedInBanner, setExpandedInBanner] = useState(false);
	const [selectedTab, setSelectedTab] =
		useState<HeadlessIABPreferenceTab | null>(null);
	const expanded = allInOne || isReopened || expandedInBanner;
	const activeTab: HeadlessIABPreferenceTab =
		selectedTab ??
		(isReopened ? iabState?.preferenceCenterTab : undefined) ??
		'purposes';

	const cardRef = useRef<HTMLElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);

	useScrollLock(shouldShow && layout.blocking);
	useFocusTrap(shouldShow && layout.blocking, cardRef);

	useEffect(() => {
		const el = scrollRef.current;
		if (!(el && expanded && shouldShow)) {
			return;
		}
		return attachScrollFades(el);
	}, [expanded, shouldShow]);

	const sessionClose = Boolean(session?.banner?.close);
	const showClose = isReopened || sessionClose;

	useEscapeFold({
		active: shouldShow,
		allInOne,
		expandedInBanner,
		isReopened,
		onClose: () => {
			setExpandedInBanner(false);
			closeUI();
		},
		onFold: () => setExpandedInBanner(false),
	});

	const displayModel = useMemo(
		() => resolveIABDialogDisplayModel(iabState),
		[iabState]
	);
	const vendors = useMemo(() => buildProcessedVendors(iabState), [iabState]);
	const purposeNames = useMemo(
		() => buildPurposeNames(iabState?.gvl?.purposes),
		[iabState?.gvl?.purposes]
	);

	const id = useId().replace(/:/gu, '');
	const titleId = `inth-iab-${id}-title`;
	const panelId = `inth-iab-${id}-panel`;

	const themeContextValue = useMemo(
		() => ({
			disableAnimation: config.disableAnimation,
			noStyle: config.noStyle,
			scrollLock: layout.blocking,
			trapFocus: layout.blocking,
		}),
		[config.disableAnimation, config.noStyle, layout.blocking]
	);
	const trackingContextValue = useMemo(
		() => ({ uiSource: isReopened ? 'iab_dialog' : uiSource }),
		[isReopened, uiSource]
	);

	if (!(shouldShow && iabState)) {
		return null;
	}

	const bannerCopy = resolveIABBannerCopy(iabT, banner);
	// The buttons take their look the way the standard banner's do: from the
	// theme, which carries a published policy's button style, then from
	// which one leads. Save leads once the options are open.
	const lookOf = (action: 'reject' | 'accept' | 'customize' | 'save') =>
		resolveActionAppearance(
			theme,
			action,
			action === 'save' || action === primaryButton
		);
	const rejectLook = lookOf('reject');
	const acceptLook = lookOf('accept');
	const trailingLook = lookOf(expanded ? 'save' : 'customize');

	const openFold = (tab: HeadlessIABPreferenceTab) => {
		setSelectedTab(tab);
		setExpandedInBanner(true);
	};

	const handleClose = () => {
		setExpandedInBanner(false);
		setSelectedTab(null);
		closeUI();
	};

	const handleAction = (kind: 'accept' | 'reject') => {
		setExpandedInBanner(false);
		setSelectedTab(null);
		if (isReopened) {
			void performDialogAction(kind);
		} else {
			void performBannerAction(kind);
		}
	};

	const handleSave = () => {
		setExpandedInBanner(false);
		setSelectedTab(null);
		void performDialogAction('customize');
	};

	const rootProps = mergeSlotProps(components?.['iab-banner']?.root, {
		baseClassName: [
			surfaceStyles.root,
			resources.presentation.root,
			iabStyles.root,
		],
		noStyle: config.noStyle,
	});
	const partnersLinkProps = mergeSlotProps(
		components?.['iab-banner']?.partnersLink,
		{
			baseClassName: iabStyles.inlineLink,
			noStyle: config.noStyle,
		}
	);
	const titleProps = mergeSlotProps(components?.['iab-banner']?.title, {
		baseClassName: surfaceStyles.title,
		noStyle: config.noStyle,
	});
	const descriptionProps = mergeSlotProps(
		components?.['iab-banner']?.description,
		{
			baseClassName: surfaceStyles.description,
			noStyle: config.noStyle,
		}
	);

	const tag = (
		<IABConsentTag
			className={resources.presentation.tag}
			hideBranding={hideBranding}
			noStyle={config.noStyle}
		/>
	);

	const tabsBody = (
		<IABFoldingTabsBody
			activeTab={activeTab}
			displayModel={displayModel}
			gutterClassName={resources.presentation.head}
			iabState={iabState}
			iabT={iabT}
			noStyle={config.noStyle}
			onSelectTab={setSelectedTab}
			purposeNames={purposeNames}
			scrollRef={scrollRef}
			vendors={vendors}
		/>
	);

	return (
		<ConsentTrackingContext.Provider value={trackingContextValue}>
			<LocalThemeContext.Provider value={themeContextValue}>
				<SurfaceStyles
					noStyle={config.noStyle}
					sheets={resources.sheets}
				/>
				<div
					{...rootProps}
					data-animation={config.disableAnimation ? 'off' : undefined}
					data-blocking={layout.blocking ? 'true' : undefined}
					data-close={showClose ? 'true' : undefined}
					data-edge-style={layout.edgeStyle}
					data-entry={lateEntry ? 'late' : undefined}
					data-expanded={expanded ? 'true' : undefined}
					data-flow={layout.flow}
					data-inth-streamed=""
					data-placement={layout.placement}
					data-reopened={isReopened ? 'true' : undefined}
					data-state="open"
					data-testid="iab-consent-banner-root"
					dir={textDirection}
					{...{ [SURFACE_ROOT_ATTRIBUTE]: isReopened ? 'dialog' : 'banner' }}
					tabIndex={-1}
				>
					{layout.blocking ? (
						<div
							aria-hidden="true"
							className={cx(config.noStyle, surfaceStyles.scrim)}
							data-testid="iab-consent-banner-overlay"
						/>
					) : null}

					<div
						className={cx(
							config.noStyle,
							surfaceStyles.shell,
							resources.presentation.shell,
							iabStyles.shell
						)}
						data-testid="iab-consent-banner-shell"
					>
						{allInOne ? null : tag}

						<section
							aria-label={iabT.banner.title}
							aria-labelledby={titleId}
							aria-modal={layout.blocking ? 'true' : undefined}
							className={cx(
								config.noStyle,
								surfaceStyles.card,
								resources.presentation.card
							)}
							data-testid="iab-consent-banner-card"
							ref={cardRef}
							role={layout.blocking ? 'dialog' : 'region'}
							tabIndex={-1}
						>
							<div
								className={cx(
									config.noStyle,
									surfaceStyles.head,
									resources.presentation.head
								)}
								data-testid="iab-consent-banner-header"
							>
								<div className={cx(config.noStyle, iabStyles.titleRow)}>
									<h2
										{...titleProps}
										id={titleId}
									>
										{iabT.banner.title}
									</h2>
								</div>

								<p {...descriptionProps}>
									{bannerCopy.descriptionBefore}
									<button
										{...partnersLinkProps}
										data-testid="iab-consent-banner-partners-link"
										onClick={(event) => {
											partnersLinkProps.onClick?.(event);
											openFold('vendors');
										}}
										onFocus={(event) => {
											partnersLinkProps.onFocus?.(event);
											warmDialogChunk();
										}}
										onPointerEnter={(event) => {
											partnersLinkProps.onPointerEnter?.(event);
											warmDialogChunk();
										}}
										type="button"
									>
										{bannerCopy.partnersLink}
									</button>
									{bannerCopy.descriptionAfter}
								</p>

								<div
									className={cx(config.noStyle, iabStyles.previewWrap)}
									{...inertProps(expanded)}
								>
									<div className={cx(config.noStyle, iabStyles.previewInner)}>
										<ul className={cx(config.noStyle, iabStyles.purposeChips)}>
											{banner.displayItems.map((name) => (
												<li
													className={cx(config.noStyle, iabStyles.purposeChip)}
													key={name}
												>
													{name}
												</li>
											))}
											{banner.remainingCount > 0 ? (
												<li>
													<button
														className={cx(config.noStyle, iabStyles.moreChip)}
														onClick={() => openFold('purposes')}
														type="button"
													>
														+{banner.remainingCount} more
													</button>
												</li>
											) : null}
										</ul>
										<p className={cx(config.noStyle, iabStyles.legalNote)}>
											{`${iabT.banner.legitimateInterestNotice} ${iabT.banner.scopeServiceSpecific}`}
										</p>
									</div>
								</div>

								{showClose ? (
									<button
										aria-label="Close"
										className={cx(config.noStyle, surfaceStyles.close)}
										data-testid="iab-consent-banner-close-button"
										onClick={handleClose}
										type="button"
									>
										<CloseIcon />
									</button>
								) : null}
							</div>

							{allInOne ? (
								<div
									className={cx(config.noStyle, resources.presentation.body)}
									data-testid="iab-consent-banner-expand-panel"
									id={panelId}
								>
									{tabsBody}
									{hideBranding ? null : (
										<div
											className={cx(
												config.noStyle,
												resources.presentation.tagSlot
											)}
										>
											{tag}
										</div>
									)}
								</div>
							) : (
								<div
									className={cx(config.noStyle, expandStyles.panel)}
									data-open={expanded}
									data-testid="iab-consent-banner-expand-panel"
									id={panelId}
									{...inertProps(!expanded)}
								>
									<div className={cx(config.noStyle, expandStyles.inner)}>
										{tabsBody}
									</div>
								</div>
							)}

							<div
								className={cx(
									config.noStyle,
									surfaceStyles.footer,
									resources.presentation.footer
								)}
								data-testid="iab-consent-banner-footer"
							>
								{/* Customize comes first, as on the standard banner, with
								    Reject and Accept together at the far end. With the
								    options open, Save takes the end instead. */}
								{expanded ? null : (
									<Button.Root
										aria-controls={panelId}
										aria-expanded={expanded}
										data-action="customize"
										data-testid="iab-consent-banner-customize-button"
										mode={trailingLook.mode}
										onClick={() => openFold('purposes')}
										onFocus={warmDialogChunk}
										onPointerEnter={warmDialogChunk}
										size="small"
										variant={trailingLook.variant}
									>
										{iabT.common.customize}
									</Button.Root>
								)}

								<div className={cx(config.noStyle, surfaceStyles.actionGroup)}>
									<Button.Root
										data-action="reject"
										data-testid="iab-consent-banner-reject-button"
										mode={rejectLook.mode}
										onClick={() => handleAction('reject')}
										size="small"
										variant={rejectLook.variant}
									>
										{iabT.common.rejectAll}
									</Button.Root>
									<Button.Root
										data-action="accept"
										data-testid="iab-consent-banner-accept-button"
										mode={acceptLook.mode}
										onClick={() => handleAction('accept')}
										size="small"
										variant={acceptLook.variant}
									>
										{iabT.common.acceptAll}
									</Button.Root>
								</div>

								{expanded ? (
									<Button.Root
										data-action="save"
										data-testid="iab-consent-dialog-save-button"
										mode={trailingLook.mode}
										onClick={handleSave}
										size="small"
										variant={trailingLook.variant}
									>
										{iabT.common.saveSettings}
									</Button.Root>
								) : null}
							</div>
						</section>
					</div>

					<span
						data-inth-stream-end=""
						hidden
					/>
				</div>
			</LocalThemeContext.Provider>
		</ConsentTrackingContext.Provider>
	);
};
