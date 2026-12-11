'use client';

import { resolveLayout } from '@inth/sdk/engine';
import type {
	ConsentContainer,
	ConsentEdgeStyle,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import type * as CoreTypes from '@inth/sdk/engine';
import { resolveIABBannerCopy } from '@inth/sdk/iab/headless';
import type { HeadlessIABPreferenceTab } from '@inth/sdk/iab/headless';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import {
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	containsComposed,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { FocusModality } from '@inth/sdk/ui/primitives/surface';
import bannerPresentation from '@inth/sdk/ui/styles/components/consent-banner';
import cardPresentation from '@inth/sdk/ui/styles/components/consent-card';
import drawerPresentation from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import * as bannerDeferred from '@inth/sdk/ui/styles/sheets/banner-deferred';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as drawerDeferred from '@inth/sdk/ui/styles/sheets/drawer-deferred';
import * as iabFirstPaintSheet from '@inth/sdk/ui/styles/sheets/iab-first-paint';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import {
	brandingTagHiddenText,
	getTextDirection,
	OPENS_IN_NEW_TAB,
	resolveBrandingTag,
} from '@inth/sdk/ui/utils';
import {
	Component,
	useCallback,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react';
import type { FC, ReactNode, RefObject } from 'react';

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
import { IABContext } from '~/context/iab-context';
import { useSessionSurface } from '~/context/session-surface-context';
import { LocalThemeContext } from '~/context/theme-context';
import {
	useBranding,
	useResolvedPresentation,
	useTranslations as useKernelTranslations,
} from '~/hooks';
import { useComponentConfig } from '~/hooks/use-component-config';
import { useFocusBlocking } from '~/hooks/use-focus-blocking';
import { useHeadlessIABConsentUI } from '~/hooks/use-headless-iab-consent-ui';
import { useIABConsentManager } from '~/hooks/use-iab-manager';
import { useIsHydrated } from '~/hooks/use-is-hydrated';
import { useLateEntry } from '~/hooks/use-late-entry';
import { useTextDirection } from '~/hooks/use-text-direction';
import { useTheme } from '~/hooks/use-theme';
import { useIdleDialogWarming } from '~/use-idle-dialog-warming';
import { useKernelSelector } from '~/use-kernel-selector';
import { useUIConfig } from '~/use-ui-config';
import { createDeferredModule } from '~/utils/create-deferred-module';
import { inertProps } from '~/utils/inert-props';
import { mergeSlotProps } from '~/utils/merge-slot-props';
import {
	registerDialogChunkWarmer,
	warmDialogChunk,
} from '~/warm-dialog-chunk';

import type { IABFoldingTabsBody } from './iab-folding-panel';
import { useIABTranslations } from './use-iab-translations';

const DEFAULT_MODELS: CoreTypes.Model[] = ['iab'];

const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

interface FoldingPanelModule {
	IABFoldingTabsBody: typeof IABFoldingTabsBody;
}

const createFoldingPanelModule = (
	load: () => Promise<FoldingPanelModule> = () =>
		importChunk(
			() => import('./iab-folding-panel'),
			(module) =>
				typeof module.IABFoldingTabsBody === 'function' ? module : undefined
		)
) => {
	const deferred = createDeferredModule(load);
	return {
		LazyIABFoldingTabsBody: deferred.component(
			(module) => module.IABFoldingTabsBody
		),
		preload: deferred.preload,
	};
};

let foldingPanelModule = createFoldingPanelModule();

/**
 * Replace or reset the lazy folding-panel loader in tests.
 *
 * @internal
 */
export const setIABFoldingPanelLoaderForTests = (
	load?: () => Promise<FoldingPanelModule>
): void => {
	foldingPanelModule = createFoldingPanelModule(load);
};

interface FoldingPanelErrorBoundaryProps {
	children: ReactNode;
	fallback: ReactNode;
	onError?: () => void;
	resetKey: string;
}

interface FoldingPanelErrorBoundaryState {
	hasError: boolean;
	resetKey: string;
}

class FoldingPanelErrorBoundary extends Component<
	FoldingPanelErrorBoundaryProps,
	FoldingPanelErrorBoundaryState
> {
	constructor(props: FoldingPanelErrorBoundaryProps) {
		super(props);
		this.state = { hasError: false, resetKey: props.resetKey };
	}

	static getDerivedStateFromError(): Partial<FoldingPanelErrorBoundaryState> {
		return { hasError: true };
	}

	static getDerivedStateFromProps(
		props: FoldingPanelErrorBoundaryProps,
		state: FoldingPanelErrorBoundaryState
	): FoldingPanelErrorBoundaryState | null {
		if (props.resetKey !== state.resetKey) {
			return { hasError: false, resetKey: props.resetKey };
		}
		return null;
	}

	componentDidCatch(): void {
		this.props.onError?.();
	}

	render(): ReactNode {
		if (this.state.hasError) {
			return this.props.fallback;
		}
		return this.props.children;
	}
}

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const CONTAINER_RESOURCES = {
	banner: {
		presentation: bannerPresentation as Readonly<Record<string, string>>,
		sheets: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			bannerDeferred,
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
			iabFirstPaintSheet,
		] as readonly SurfaceStyleSheet[],
	},
	drawer: {
		presentation: drawerPresentation as Readonly<Record<string, string>>,
		sheets: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			drawerDeferred,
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
	 * Which preference-centre tab to open on when expanded or reopened.
	 * @default 'purposes'
	 */
	initialTab?: HeadlessIABPreferenceTab;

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

/** The IAB banner's "Consent by" tag. Only the Inth backend hides it. */
const IABConsentTag = ({ className }: { className?: string }): ReactNode => {
	const branding = useBranding();
	const kernelTranslations = useKernelTranslations();
	const { common } = useTranslations();
	const isHydrated = useIsHydrated();
	const tag = resolveBrandingTag({
		branding,
		hostname: isHydrated ? window.location.hostname : undefined,
	});
	if (!tag) {
		return null;
	}
	const rawCommon = (
		kernelTranslations?.translations as
			| { common?: { opensInNewTab?: string; securedBy?: string } }
			| undefined
	)?.common;
	const rawSecuredBy = rawCommon?.securedBy;
	const tagDir = rawSecuredBy
		? getTextDirection(kernelTranslations?.language)
		: 'ltr';

	return (
		<a
			className={[surfaceStyles.tag, className].filter(Boolean).join(' ')}
			dir={tagDir}
			href={tag.href}
			rel="noreferrer"
			target="_blank"
		>
			<span>{rawSecuredBy ?? common?.securedBy ?? 'Consent by'}</span>
			<BrandMarkIcon
				className={surfaceStyles.tagMark}
				mark={tag.brand === 'inth' ? 'inth' : 'c15t'}
			/>
			<span className={surfaceStyles.visuallyHidden}>
				{brandingTagHiddenText(
					tag.brand,
					rawCommon?.opensInNewTab ?? common?.opensInNewTab ?? OPENS_IN_NEW_TAB
				)}
			</span>
		</a>
	);
};

const useEscapeFold = ({
	active,
	allInOne,
	blocking,
	expandedInBanner,
	isReopened,
	onClose,
	onFold,
	shellRef,
}: {
	active: boolean;
	allInOne: boolean;
	blocking: boolean;
	expandedInBanner: boolean;
	isReopened: boolean;
	onClose: () => void;
	onFold: () => void;
	shellRef: RefObject<HTMLDivElement | null>;
}) => {
	useEffect(() => {
		if (!active) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			const shell = shellRef.current;
			const activeEl = deepActiveElement(document);
			const focusInside = Boolean(shell && containsComposed(shell, activeEl));
			if (!(blocking || focusInside)) {
				return;
			}
			if (isReopened) {
				event.preventDefault();
				onClose();
			} else if (expandedInBanner && !allInOne) {
				event.preventDefault();
				onFold();
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [
		active,
		allInOne,
		blocking,
		expandedInBanner,
		isReopened,
		onClose,
		onFold,
		shellRef,
	]);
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
 * The preference-centre body and its styles load on demand: in idle time
 * while the banner shows, on hover or focus of Customize / partners link, or
 * when expanded.
 *
 * @public
 */
// oxlint-disable-next-line complexity -- Surface coordinates layout, folding state, lazy panel warming, focus trapping and IAB disclosures.
export const IABConsentBanner: FC<IABConsentBannerProps> = ({
	noStyle: localNoStyle,
	disableAnimation: localDisableAnimation,
	scrollLock: localScrollLock,
	trapFocus: localTrapFocus,
	primaryButton = 'customize',
	initialTab,
	models = DEFAULT_MODELS,
	uiSource = 'iab_banner',
	container,
	edgeStyle,
	blockUntilChoice,
}) => {
	const iabT = useIABTranslations();
	const { common } = useTranslations();
	const iabContext = useContext(IABContext);
	const {
		activeUI,
		banner,
		closeUI,
		iab: iabState,
		performBannerAction,
		performDialogAction,
	} = useHeadlessIABConsentUI();

	const legacyBannerBlocking = useFocusBlocking(
		'prompt',
		localScrollLock,
		localTrapFocus
	);
	const legacyDialogBlocking = useFocusBlocking(
		'preferences',
		localScrollLock,
		localTrapFocus
	);
	const { policyBanner, policyDialog, language } = useIABConsentManager({
		preferences: { blocking: legacyDialogBlocking },
		prompt: { blockUntilChoice: blockUntilChoice ?? legacyBannerBlocking },
	});
	const presentation = useResolvedPresentation();
	const session = useSessionSurface();
	const phone = usePhoneLayout();
	const { components } = useUIConfig();
	const { theme } = useTheme();
	const branding = useBranding();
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

	const isTcfPolicy = useKernelSelector(isTcfPolicySnapshot);
	const asksAgain = iabState?.askAgain === true;
	const isChoiceFirstLayer = useKernelSelector(
		(snapshot) => snapshot.firstLayer === 'choice'
	);
	const modelMatches = isTcfPolicy && models.includes('iab');
	const isReopened = activeUI === 'dialog';
	const effectiveBlocking = isReopened
		? policyDialog.blocking
		: layout.blocking;

	const config = useComponentConfig({
		disableAnimation: localDisableAnimation,
		noStyle: localNoStyle,
		scrollLock: effectiveBlocking,
		trapFocus: effectiveBlocking,
	});

	const resources = CONTAINER_RESOURCES[layout.type];
	const sheetsReady = useSurfaceSheetsReady(
		resources.sheets,
		config.noStyle,
		true
	);

	const shouldShow =
		sheetsReady &&
		Boolean(iabState?.config.enabled) &&
		modelMatches &&
		((activeUI === 'banner' &&
			banner.isReady &&
			(isChoiceFirstLayer || asksAgain)) ||
			isReopened);

	const lateEntry = useLateEntry(shouldShow) && !config.disableAnimation;
	const allInOne = layout.flow === 'all-in-one';

	const [expandedInBanner, setExpandedInBanner] = useState(false);
	const [selectedTab, setSelectedTab] =
		useState<HeadlessIABPreferenceTab | null>(null);
	const requestedTabVersion =
		iabContext && 'requestedTabVersion' in iabContext
			? (iabContext.requestedTabVersion ?? 0)
			: 0;
	const [prevIsReopened, setPrevIsReopened] = useState(isReopened);
	const [prevShouldShow, setPrevShouldShow] = useState(shouldShow);
	const [prevRequestedTabVersion, setPrevRequestedTabVersion] =
		useState(requestedTabVersion);
	if (isReopened !== prevIsReopened) {
		setPrevIsReopened(isReopened);
		setSelectedTab(null);
		setExpandedInBanner(false);
	}
	if (shouldShow !== prevShouldShow) {
		setPrevShouldShow(shouldShow);
		if (!shouldShow) {
			setExpandedInBanner(false);
			setSelectedTab(null);
		}
	}
	if (requestedTabVersion !== prevRequestedTabVersion) {
		setPrevRequestedTabVersion(requestedTabVersion);
		setSelectedTab(null);
	}
	const [panelReady, setPanelReady] = useState(false);
	const [panelError, setPanelError] = useState(false);
	const [panelRetryKey, setPanelRetryKey] = useState(0);
	const expanded = allInOne || isReopened || expandedInBanner;
	const [panelWanted, setPanelWanted] = useState(expanded && shouldShow);
	if (expanded && shouldShow && !panelWanted) {
		setPanelWanted(true);
	}
	if ((!expanded || !shouldShow) && panelError) {
		setPanelError(false);
		setPanelReady(false);
		setPanelWanted(false);
		setPanelRetryKey((count) => count + 1);
	}

	const requestedPreferenceTab =
		iabContext && 'requestedTab' in iabContext
			? (iabContext.requestedTab ?? undefined)
			: iabState?.preferenceCenterTab;
	const activeTab: HeadlessIABPreferenceTab =
		selectedTab ??
		(isReopened ? requestedPreferenceTab : undefined) ??
		initialTab ??
		'purposes';

	const rootRef = useRef<HTMLDivElement>(null);
	const shellRef = useRef<HTMLDivElement>(null);
	const cardRef = useRef<HTMLElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const pendingPanelFocus = useRef<FocusModality | null>(null);
	const openerRef = useRef<Element | null>(null);
	const wasReopenedRef = useRef(false);
	const pendingFoldFocusRef = useRef(false);

	// Capture opener before attaching the trap, which moves focus synchronously.
	useEffect(() => {
		if (isReopened && shouldShow && !wasReopenedRef.current) {
			openerRef.current = deepActiveElement(document);
			pendingPanelFocus.current = readFocusModality();
			wasReopenedRef.current = true;
		} else if (!(isReopened && shouldShow) && wasReopenedRef.current) {
			wasReopenedRef.current = false;
			const opener = openerRef.current;
			openerRef.current = null;
			const active = deepActiveElement(document);
			const lost =
				active === null ||
				active === document.body ||
				Boolean(rootRef.current?.contains(active));
			if (lost) {
				restoreFocus({ fallbacks: RETURN_TARGETS, opener });
			}
		}
	}, [isReopened, shouldShow]);

	useEffect(() => {
		const root = rootRef.current;
		const shell = shellRef.current;
		if (!(shouldShow && effectiveBlocking && root && shell)) {
			return;
		}
		const previousFocus = deepActiveElement(document);
		const release = attachPageBlock(root);
		const untrap = attachTopLayerTrap(shell, {
			initialFocus: cardRef.current ?? 'first-tabbable',
			returnFocus: () =>
				previousFocus instanceof HTMLElement &&
				previousFocus.isConnected &&
				!root.contains(previousFocus)
					? previousFocus
					: null,
		});
		return () => {
			release();
			untrap();
		};
	}, [shouldShow, effectiveBlocking]);

	useEffect(() => {
		const modality = pendingPanelFocus.current;
		if (!(shouldShow && expanded && panelReady && modality)) {
			return;
		}
		pendingPanelFocus.current = null;
		return focusExpandedPanel({
			container: () => (allInOne ? scrollRef.current : panelRef.current),
			fallback: () => cardRef.current,
			modality,
		});
	}, [allInOne, expanded, panelReady, shouldShow]);

	// Warm the lazy folding-panel chunk on idle while the banner is shown,
	// or whenever a shared warm signal fires under a matching IAB model.
	const canWarm =
		Boolean(iabState?.config.enabled) && modelMatches && !allInOne;

	useEffect(() => {
		if (!canWarm) {
			return;
		}
		return registerDialogChunkWarmer(() => {
			void foldingPanelModule.preload();
		});
	}, [canWarm]);

	useIdleDialogWarming(canWarm && activeUI === 'banner');

	useEffect(() => {
		const el = scrollRef.current;
		if (!(el && expanded && shouldShow && panelReady)) {
			return;
		}
		return attachScrollFades(el);
	}, [expanded, panelReady, shouldShow]);

	const sessionClose = Boolean(session?.banner?.close);
	const showClose = isReopened || sessionClose;

	const handleClose = useCallback(() => {
		setExpandedInBanner(false);
		setSelectedTab(null);
		closeUI();
	}, [closeUI]);

	const handleFold = useCallback(() => {
		pendingFoldFocusRef.current = true;
		setExpandedInBanner(false);
		setSelectedTab(null);
	}, []);

	useEffect(() => {
		if (!pendingFoldFocusRef.current || expanded) {
			return;
		}
		pendingFoldFocusRef.current = false;
		rootRef.current
			?.querySelector<HTMLElement>(
				'[data-testid="iab-consent-banner-customize-button"]'
			)
			?.focus({ preventScroll: true });
	}, [expanded]);

	const handlePanelReady = useCallback(() => {
		setPanelReady(true);
	}, []);

	const handlePanelError = useCallback(() => {
		setPanelReady(false);
		setPanelError(true);
	}, []);

	const handlePanelRetry = useCallback(() => {
		setPanelError(false);
		setPanelRetryKey((count) => count + 1);
	}, []);

	useEscapeFold({
		active: shouldShow,
		allInOne,
		blocking: effectiveBlocking,
		expandedInBanner,
		isReopened,
		onClose: handleClose,
		onFold: handleFold,
		shellRef,
	});

	const id = useId().replace(/:/gu, '');
	const titleId = `inth-iab-${id}-title`;
	const descriptionId = `inth-iab-${id}-description`;
	const panelId = `inth-iab-${id}-panel`;

	const themeContextValue = useMemo(
		() => ({
			disableAnimation: config.disableAnimation,
			noStyle: config.noStyle,
			scrollLock: effectiveBlocking,
			trapFocus: effectiveBlocking,
		}),
		[config.disableAnimation, config.noStyle, effectiveBlocking]
	);
	const trackingContextValue = useMemo(
		() => ({ uiSource: isReopened ? 'iab_dialog' : uiSource }),
		[isReopened, uiSource]
	);

	if (!(shouldShow && iabState)) {
		return null;
	}

	const bannerCopy = resolveIABBannerCopy(iabT, banner);
	const isGvlLoading = iabState.isLoadingGVL || !iabState.gvl;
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

	const warmFoldingPanel = () => {
		void foldingPanelModule.preload();
		warmDialogChunk();
	};

	const openFold = (
		tab: HeadlessIABPreferenceTab,
		event?: {
			detail?: number;
			nativeEvent?: Event;
			pointerType?: string;
			type?: string;
		} | null
	) => {
		pendingPanelFocus.current = readFocusModality(event);
		setPanelWanted(true);
		setSelectedTab(tab);
		setExpandedInBanner(true);
		cardRef.current?.focus({ preventScroll: true });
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

	const tag =
		branding === 'none' ? null : (
			<IABConsentTag className={resources.presentation.tag} />
		);

	const { LazyIABFoldingTabsBody } = foldingPanelModule;
	const tabsBody = panelWanted ? (
		<FoldingPanelErrorBoundary
			fallback={
				<div
					className={cx(config.noStyle, iabStyles.loadingState)}
					data-testid="iab-folding-panel-error"
					role="alert"
				>
					<span>{iabT.common.loadError}</span>
					<Button.Root
						data-testid="iab-folding-panel-retry"
						mode="stroke"
						noStyle={config.noStyle}
						onClick={handlePanelRetry}
						size="small"
						type="button"
						variant="neutral"
					>
						{iabT.common.retry}
					</Button.Root>
				</div>
			}
			onError={handlePanelError}
			resetKey={`${expanded}:${panelRetryKey}`}
		>
			<LazyIABFoldingTabsBody
				activeTab={activeTab}
				gutterClassName={resources.presentation.head}
				iabState={iabState}
				iabT={iabT}
				key={panelRetryKey}
				language={language}
				noStyle={config.noStyle}
				onReady={handlePanelReady}
				onSelectTab={setSelectedTab}
				scrollRef={scrollRef}
			/>
		</FoldingPanelErrorBoundary>
	) : null;

	return (
		<ConsentTrackingContext.Provider value={trackingContextValue}>
			<LocalThemeContext.Provider value={themeContextValue}>
				<SurfaceStyles
					keepBranding
					noStyle={config.noStyle}
					sheets={resources.sheets}
				/>
				<div
					{...rootProps}
					data-animation={config.disableAnimation ? 'off' : undefined}
					data-blocking={effectiveBlocking ? 'true' : undefined}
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
					ref={rootRef}
					{...{ [SURFACE_ROOT_ATTRIBUTE]: isReopened ? 'dialog' : 'banner' }}
					tabIndex={-1}
				>
					{effectiveBlocking ? (
						<div
							aria-hidden="true"
							className={cx(config.noStyle, surfaceStyles.scrim)}
							data-testid="iab-consent-banner-overlay"
						/>
					) : null}

					<div
						aria-describedby={
							isReopened || effectiveBlocking ? descriptionId : undefined
						}
						aria-labelledby={
							isReopened || effectiveBlocking ? titleId : undefined
						}
						aria-modal={effectiveBlocking ? 'true' : undefined}
						className={cx(
							config.noStyle,
							surfaceStyles.shell,
							resources.presentation.shell,
							iabStyles.shell
						)}
						data-testid="iab-consent-banner-shell"
						ref={shellRef}
						role={isReopened || effectiveBlocking ? 'dialog' : undefined}
					>
						{tag}

						<section
							aria-labelledby={
								isReopened || effectiveBlocking ? undefined : titleId
							}
							className={cx(
								config.noStyle,
								surfaceStyles.card,
								resources.presentation.card
							)}
							data-testid="iab-consent-banner-card"
							ref={cardRef}
							role={isReopened || effectiveBlocking ? undefined : 'region'}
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

								<p
									{...descriptionProps}
									id={descriptionId}
								>
									{banner.isReady ? (
										<>
											{bannerCopy.descriptionBefore}
											<button
												{...partnersLinkProps}
												data-testid="iab-consent-banner-partners-link"
												onClick={(event) => {
													partnersLinkProps.onClick?.(event);
													openFold('vendors', event);
												}}
												onFocus={(event) => {
													partnersLinkProps.onFocus?.(event);
													warmFoldingPanel();
												}}
												onPointerEnter={(event) => {
													partnersLinkProps.onPointerEnter?.(event);
													warmFoldingPanel();
												}}
												type="button"
											>
												{bannerCopy.partnersLink}
											</button>
											{bannerCopy.descriptionAfter}
										</>
									) : (
										iabT.preferenceCenter.description
									)}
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
														onClick={(event) => openFold('purposes', event)}
														onFocus={warmFoldingPanel}
														onPointerEnter={warmFoldingPanel}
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
										aria-label={common?.close ?? 'Close'}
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
								</div>
							) : (
								<div
									className={cx(config.noStyle, expandStyles.panel)}
									data-open={expanded}
									data-testid="iab-consent-banner-expand-panel"
									id={panelId}
									ref={panelRef}
									tabIndex={-1}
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
										onClick={(event) =>
											openFold(initialTab ?? 'purposes', event)
										}
										onFocus={warmFoldingPanel}
										onPointerEnter={warmFoldingPanel}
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
										disabled={!banner.isReady}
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
										disabled={!banner.isReady}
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
										disabled={isGvlLoading}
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
