/**
 * What the unified folding IAB TCF banner shows on a policies session.
 *
 * `iab-prompt.astro` renders this on the server when the policy carries the
 * `iab-tcf` adapter and a GVL is available. The browser renders the same model
 * when the server could not (a prerendered page, a vendor list that arrives
 * later from `createSessionIAB`, or reopened preferences via `openDialog()`).
 */

import {
	defaultTranslationConfig,
	resolveIABBannerCopy,
	resolveIABBannerSummary,
	resolveIABCopy,
	resolveLayout,
} from '@inth/sdk/engine';
import type {
	ConsentContainer,
	ConsentEdgeStyle,
	ConsentPresentation,
	IABTranslations,
	KernelIABState,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import type { Translations } from '@inth/sdk/translations';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { AllThemeKeys, Theme } from '@inth/sdk/ui/theme';
import { getTextDirection, OPENS_IN_NEW_TAB } from '@inth/sdk/ui/utils';

import type { IABPromptClassNames } from './banner-class-names.model';
import { joinClasses } from './banner-class-names.model';
import { resolveSlotBinding } from './theme-slots.model';

/** An action on the IAB banner. */
export type IABAction = 'reject' | 'accept' | 'customize' | 'save';

/** Supported folding container types for the IAB banner. */
export type IABContainerType = 'card' | 'banner' | 'drawer';

/** The `<IABConsentBanner />` props that shape its markup. */
export interface IABPromptProps {
	/** Which action leads, and so takes the primary button style. */
	primaryButton?: 'reject' | 'accept' | 'customize';
	/** Ship the DOM without the bundled stylesheet's class names. */
	noStyle?: boolean;
	/**
	 * Skip the entry animation. Defaults to the integration's
	 * `disableAnimation`.
	 */
	disableAnimation?: boolean;
	/** Extra class on the banner root. */
	class?: string;
	/**
	 * Block the page while the banner shows: a backdrop, scroll lock and
	 * focus trap. An explicit `presentation.prompt.blockUntilChoice` wins
	 * over it.
	 */
	scrollLock?: boolean;
	/**
	 * A Card, Banner or Drawer, and where it sits.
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

/** Input for {@link resolveIABPromptModel}. */
export interface IABPromptModelInput {
	/** Whether the resolved policy carries the `iab-tcf` adapter. */
	isIabPolicy: boolean;
	/** Current TCF state (from server GVL or `runtime.iab.getState()`). */
	iabState: Readonly<KernelIABState> | null;
	/** Active language tag, for `lang` and text direction. */
	language?: string;
	/** Optional translation overrides for IAB strings. */
	translations?: Partial<Translations>;
	props: IABPromptProps;
	/** The integration's `presentation` option. */
	presentation?: ConsentPresentation;
	/** The integration's `disableAnimation` option. */
	disableAnimation?: boolean;
	/** The stylesheet class names the markup uses. */
	classNames: IABPromptClassNames;
	/** The theme, for `slots` and for the buttons' `consentActions`. */
	theme?: Theme;
	/** Viewport kind (`'desktop'` for SSR, `'phone'` under phone media query). */
	viewport?: 'desktop' | 'phone';
}

/** One banner button. */
export interface IABPromptButton {
	action: IABAction;
	label: string;
	mode: string | undefined;
	variant: string | undefined;
	className: string;
	style: string | undefined;
}

/** Everything the unified folding IAB banner markup needs. */
export interface IABPromptModel {
	canRender: boolean;
	vendorListReady: boolean;
	blocking: boolean;
	disableAnimation: boolean;
	layout: ResolvedConsentLayout & { type: IABContainerType };
	textDirection: 'ltr' | 'rtl';
	language: string | undefined;
	position: string;
	copy: {
		title: string;
		descriptionBefore: string;
		partnersLink: string;
		descriptionAfter: string;
		andMore: string | undefined;
		remainingCount: number;
		notice: string;
		securedBy: string;
		/** `common.opensInNewTab`, in the language of `securedBy`. */
		opensInNewTab: string;
		closeLabel: string;
	};
	displayItems: string[];
	choiceButtons: IABPromptButton[];
	customizeButton: IABPromptButton;
	saveButton: IABPromptButton;
	classes: {
		root: string;
		overlay: string;
		shell: string;
		card: string;
		header: string;
		titleRow: string;
		title: string;
		close: string;
		description: string;
		partnersLink: string;
		previewWrap: string;
		previewInner: string;
		purposeChips: string;
		purposeChip: string;
		moreChip: string;
		notice: string;
		expandPanel: string;
		expandInner: string;
		gutter: string;
		body: string;
		/** The "Consent by" tag's classes, which `noStyle` does not drop. */
		tag: string;
		tagMark: string;
		visuallyHidden: string;
		footer: string;
		actionGroup: string;
		button: string;
	};
	styles: Partial<Record<keyof IABPromptModel['classes'], string>>;
}

type IABSummary = ReturnType<typeof resolveIABBannerSummary>;

interface IABBannerCopy {
	iab: IABTranslations;
	securedBy: string;
	opensInNewTab: string;
	closeLabel: string;
}

const resolveBannerTranslations = function resolveBannerTranslations(
	bundle: Partial<Translations> | undefined
): IABBannerCopy {
	const fallbackCommon = defaultTranslationConfig.translations.en?.common;
	return {
		closeLabel: bundle?.common?.close ?? fallbackCommon?.close ?? 'Close',
		iab: resolveIABCopy(bundle),
		opensInNewTab:
			bundle?.common?.opensInNewTab ??
			fallbackCommon?.opensInNewTab ??
			OPENS_IN_NEW_TAB,
		securedBy: bundle?.common?.securedBy ?? fallbackCommon?.securedBy ?? '',
	};
};

const resolveBannerCopy = function resolveBannerCopy(
	{ iab, securedBy, opensInNewTab, closeLabel }: IABBannerCopy,
	summary: IABSummary
): IABPromptModel['copy'] {
	const { banner } = iab;
	return {
		...resolveIABBannerCopy(iab, summary),
		closeLabel,
		notice: `${banner.legitimateInterestNotice} ${banner.scopeServiceSpecific}`,
		opensInNewTab,
		remainingCount: summary.remainingCount,
		securedBy,
		title: banner.title,
	};
};

const IAB_PROMPT_SLOTS = {
	card: 'iabConsentBannerCard',
	footer: 'iabConsentBannerFooter',
	header: 'iabConsentBannerHeader',
	overlay: 'iabConsentBannerOverlay',
	root: 'iabConsentBanner',
} as const satisfies Partial<
	Record<keyof IABPromptModel['classes'], AllThemeKeys>
>;

const resolveIABLayout = function resolveIABLayout(
	input: IABPromptModelInput
): ResolvedConsentLayout & { type: IABContainerType } {
	const { props, presentation, viewport = 'desktop' } = input;
	const explicitBlocking =
		props.blockUntilChoice ??
		presentation?.prompt?.blockUntilChoice ??
		props.scrollLock;
	const raw = resolveLayout({
		blockUntilChoice: explicitBlocking,
		container: props.container ?? presentation?.prompt?.container,
		edgeStyle: props.edgeStyle ?? presentation?.prompt?.edgeStyle,
		model: 'iab',
		prompt: 'choice',
		viewport,
	});
	const base = (
		raw.type === 'pill'
			? resolveLayout({
					blockUntilChoice: raw.blocking,
					container: {
						edge: raw.placement === 'pill-top' ? 'top' : 'bottom',
						type: 'banner',
					},
					edgeStyle: 'inset',
					model: 'iab',
					prompt: 'choice',
					viewport,
				})
			: raw
	) as ResolvedConsentLayout & { type: IABContainerType };
	const blocking =
		explicitBlocking === undefined
			? base.blocking
			: explicitBlocking || base.placement === 'card-center';
	return blocking === base.blocking ? base : { ...base, blocking };
};

const resolveIABClasses = function resolveIABClasses(
	classNames: IABPromptClassNames,
	containerType: IABContainerType,
	props: IABPromptProps,
	theme: Theme | undefined
): Pick<IABPromptModel, 'classes' | 'styles'> {
	const { surface, expand, iabSurface, button } = classNames;
	const container = classNames[containerType];
	const noStyle = props.noStyle === true;
	const cls = (...names: (string | undefined)[]): string =>
		noStyle ? '' : joinClasses(...names);
	const classes: IABPromptModel['classes'] = {
		actionGroup: cls(surface.actionGroup, container.actionGroup),
		body: cls(container.body),
		button: cls(button.button),
		card: cls(surface.card, container.card),
		close: cls(surface.close),
		description: cls(surface.description),
		expandInner: cls(expand.inner),
		expandPanel: cls(expand.panel),
		footer: cls(surface.footer, container.footer),
		gutter: cls(container.head),
		header: cls(surface.head, container.head),
		moreChip: cls(iabSurface.moreChip),
		notice: cls(iabSurface.legalNote),
		overlay: cls(surface.scrim),
		partnersLink: cls(iabSurface.inlineLink),
		previewInner: cls(iabSurface.previewInner),
		previewWrap: cls(iabSurface.previewWrap),
		purposeChip: cls(iabSurface.purposeChip),
		purposeChips: cls(iabSurface.purposeChips),
		root: cls(surface.root, container.root, iabSurface.root),
		shell: cls(surface.shell, container.shell, iabSurface.shell),
		tag: joinClasses(surface.tag, container.tag),
		tagMark: joinClasses(surface.tagMark),
		title: cls(surface.title),
		titleRow: cls(iabSurface.titleRow),
		visuallyHidden: joinClasses(surface.visuallyHidden),
	};
	const styles: IABPromptModel['styles'] = {};
	for (const [name, key] of Object.entries(IAB_PROMPT_SLOTS) as [
		keyof typeof IAB_PROMPT_SLOTS,
		AllThemeKeys,
	][]) {
		const binding = resolveSlotBinding(theme, key, classes[name]);
		classes[name] = binding.class;
		styles[name] = binding.style;
	}
	classes.root = joinClasses(classes.root, props.class);
	return { classes, styles };
};

const resolveIABButton = function resolveIABButton(
	action: IABAction,
	{ iab }: IABBannerCopy,
	props: IABPromptProps,
	buttonClass: string,
	theme: Theme | undefined
): IABPromptButton {
	const labels: Record<IABAction, string> = {
		accept: iab.common.acceptAll,
		customize: iab.common.customize,
		reject: iab.common.rejectAll,
		save: iab.common.saveSettings,
	};
	const label = labels[action];
	const appearance = resolveActionAppearance(
		theme,
		action,
		action === 'save' || action === (props.primaryButton ?? 'customize')
	);
	const slot = resolveSlotBinding(
		theme,
		appearance.variant === 'primary' ? 'buttonPrimary' : 'buttonSecondary',
		buttonClass
	);
	if (props.noStyle) {
		return {
			action,
			className: slot.class,
			label,
			mode: undefined,
			style: slot.style,
			variant: undefined,
		};
	}
	return {
		action,
		className: slot.class,
		label,
		mode: appearance.mode,
		style: slot.style,
		variant: appearance.variant,
	};
};

/**
 * Resolve the unified folding IAB banner's layout, copy, summary, buttons and
 * class names.
 */
export const resolveIABPromptModel = function resolveIABPromptModel(
	input: IABPromptModelInput
): IABPromptModel {
	const { iabState, isIabPolicy, props } = input;
	const layout = resolveIABLayout(input);
	const disableAnimation =
		props.disableAnimation ?? input.disableAnimation ?? false;
	const summary = resolveIABBannerSummary(
		iabState?.enabled === false ? null : iabState,
		{ maxItems: Number.POSITIVE_INFINITY }
	);
	const translations = resolveBannerTranslations(input.translations);
	const textDirection = getTextDirection(input.language);
	const classesAndStyles = resolveIABClasses(
		input.classNames,
		layout.type,
		props,
		input.theme
	);
	const button = (action: IABAction) =>
		resolveIABButton(
			action,
			translations,
			props,
			classesAndStyles.classes.button,
			input.theme
		);

	return {
		blocking: layout.blocking,
		canRender: isIabPolicy && summary.isReady,
		choiceButtons: (['reject', 'accept'] as const).map(button),
		...classesAndStyles,
		copy: resolveBannerCopy(translations, summary),
		customizeButton: button('customize'),
		disableAnimation,
		displayItems: [...summary.displayItems],
		language: input.language,
		layout,
		position: layout.placement,
		saveButton: button('save'),
		textDirection,
		vendorListReady: summary.isReady,
	};
};
