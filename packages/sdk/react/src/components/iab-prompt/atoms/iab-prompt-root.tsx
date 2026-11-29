'use client';

import type * as CoreTypes from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import styles from '@inth/sdk/ui/styles/components/iab-consent-banner';
import {
	forwardRef as createForwardRef,
	useEffect,
	useMemo,
	useRef,
} from 'react';
import type { CSSProperties, FC, HTMLAttributes, ReactNode } from 'react';

import { ConsentTrackingContext } from '~/context/consent-tracking-context';
import { LocalThemeContext } from '~/context/theme-context';
import { useActiveUI, useSetActiveUI } from '~/hooks';
import { useFocusBlocking } from '~/hooks/use-focus-blocking';
import { useIABConsentManager } from '~/hooks/use-iab-manager';
import { useLateEntry } from '~/hooks/use-late-entry';
import { useTextDirection } from '~/hooks/use-text-direction';
import type { CSSPropertiesWithVars } from '~/types/theme';
import { useKernelSelector } from '~/use-kernel-selector';
import { useUIConfig } from '~/use-ui-config';
import { mergeSlotProps } from '~/utils/merge-slot-props';

import { IAB_FIRST_PAINT_SHEETS } from '../../shared/iab-first-paint-sheets';
import {
	SurfaceStyles,
	useSurfaceSheetsReady,
} from '../../shared/surface-styles';
import { IABConsentBannerOverlay } from './iab-prompt-overlay';

const DEFAULT_MODELS: CoreTypes.Model[] = ['iab'];

/**
 * Whether the IAB banner owns the first layer: under an IAB TCF policy, when
 * the session owes a first-layer choice, or when the IAB module has to ask
 * the visitor again (`askAgain`), though the session owes none.
 */
const matchesBannerModel = (
	snapshot: CoreTypes.ConsentSnapshot,
	models: readonly CoreTypes.Model[],
	asksAgain: boolean
): boolean =>
	snapshot.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true &&
	(snapshot.firstLayer === 'choice' || asksAgain) &&
	models.includes('iab');

interface IABConsentBannerRootProps extends HTMLAttributes<HTMLDivElement> {
	children: ReactNode;
	noStyle?: boolean;
	disableAnimation?: boolean;
	scrollLock?: boolean;
	trapFocus?: boolean;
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
}

const IABConsentBannerRootChildren = createForwardRef<
	HTMLDivElement,
	IABConsentBannerRootChildrenProps
>(
	(
		{
			children,
			className,
			style,
			className: forwardedClassName,
			disableAnimation,
			noStyle,
			models = DEFAULT_MODELS,
			...props
		}: IABConsentBannerRootChildrenProps & {
			style?: CSSProperties;
			className?: string;
		},
		ref
	) => {
		const activeUI = useActiveUI();
		const setActiveUI = useSetActiveUI();
		const { components } = useUIConfig();
		const { iab } = useIABConsentManager();
		const asksAgain = iab?.askAgain === true;
		const matchesModel = useKernelSelector((snapshot) =>
			matchesBannerModel(snapshot, models, asksAgain)
		);
		// The session owes no first layer when the IAB module asks again, so
		// nothing else opens the banner. Once per ask: a visitor who closes it
		// is asked on the next page load, not on every render.
		const openedToAskAgain = useRef(false);
		useEffect(() => {
			if (!asksAgain) {
				openedToAskAgain.current = false;
				return;
			}
			if (
				!openedToAskAgain.current &&
				matchesModel &&
				(activeUI ?? 'none') === 'none'
			) {
				openedToAskAgain.current = true;
				setActiveUI('banner');
			}
		}, [activeUI, asksAgain, matchesModel, setActiveUI]);
		const language = useKernelSelector(
			(snapshot) =>
				(snapshot.wording as { language?: string } | null | undefined)
					?.language ??
				snapshot.overrides.language ??
				snapshot.translations?.language ??
				'en'
		);
		const textDirection = useTextDirection(language);
		const sheetsReady = useSurfaceSheetsReady(IAB_FIRST_PAINT_SHEETS, noStyle);
		const shouldShowBanner =
			sheetsReady && activeUI === 'banner' && matchesModel;
		// A banner that arrives after the page painted fades in.
		const lateEntry = useLateEntry(shouldShowBanner) && !disableAnimation;
		const contentStyle = mergeSlotProps(components?.['iab-banner']?.root, {
			baseClassName: [styles.root],
			className: className || forwardedClassName,
			noStyle,
			style: style as CSSPropertiesWithVars<Record<string, never>>,
			...props,
		});

		const finalClassName = noStyle
			? contentStyle.className || ''
			: `${contentStyle.className || ''} ${styles.bannerVisible}${disableAnimation ? '' : ` ${styles.bannerEntering}`}`;
		if (!shouldShowBanner) {
			return null;
		}

		// Rendered inline rather than through a portal so the banner exists in
		// server HTML; the stylesheet positions it with `position: fixed`.
		return (
			<>
				<SurfaceStyles
					sheets={IAB_FIRST_PAINT_SHEETS}
					noStyle={noStyle}
				/>
				<IABConsentBannerOverlay />
				<div
					ref={ref}
					{...contentStyle}
					className={finalClassName}
					data-position="bottom-left"
					data-entry={lateEntry ? 'late' : undefined}
					data-testid="iab-consent-banner-root"
					{...{ [SURFACE_ROOT_ATTRIBUTE]: 'banner' }}
					data-inth-streamed=""
					dir={textDirection}
					tabIndex={-1}
				>
					{children}
					<span
						data-inth-stream-end=""
						hidden
					/>
				</div>
			</>
		);
	}
);
const IABConsentBannerRoot: FC<IABConsentBannerRootProps> = ({
	children,
	className,
	noStyle,
	disableAnimation,
	scrollLock,
	trapFocus,
	models,
	uiSource,
	...props
}) => {
	const blocking = useFocusBlocking('prompt', scrollLock, trapFocus);
	const { policyBanner } = useIABConsentManager({
		prompt: { blockUntilChoice: blocking },
	});
	const resolvedScrollLock = policyBanner.blocking;
	const contextValue = useMemo(
		() => ({
			disableAnimation,
			noStyle,
			scrollLock: resolvedScrollLock,
			trapFocus: resolvedScrollLock,
		}),
		[disableAnimation, noStyle, resolvedScrollLock]
	);
	const trackingContextValue = useMemo(
		() => ({ uiSource: uiSource ?? 'iab_banner' }),
		[uiSource]
	);

	return (
		<ConsentTrackingContext.Provider value={trackingContextValue}>
			<LocalThemeContext.Provider value={contextValue}>
				<IABConsentBannerRootChildren
					disableAnimation={disableAnimation}
					className={className}
					noStyle={noStyle}
					models={models}
					{...props}
				>
					{children}
				</IABConsentBannerRootChildren>
			</LocalThemeContext.Provider>
		</ConsentTrackingContext.Provider>
	);
};

interface IABConsentBannerRootChildrenProps extends HTMLAttributes<HTMLDivElement> {
	children: ReactNode;
	noStyle?: boolean;
	disableAnimation?: boolean;
	/**
	 * Which consent models this banner responds to.
	 * @default ['iab']
	 */
	models?: CoreTypes.Model[];
}

IABConsentBannerRootChildren.displayName = 'IABConsentBannerRootChildren';

export { IABConsentBannerRoot };
