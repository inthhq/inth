/**
 * What the IAB TCF banner shows on a policies session.
 *
 * `iab-prompt.astro` renders this on the server when the policy carries the
 * `iab-tcf` adapter and a GVL is available. The browser renders the same model
 * when the server could not (a prerendered page or a vendor list that arrives
 * later from `createSessionIAB`).
 */

import {
	defaultTranslationConfig,
	resolveIABBannerCopy,
	resolveIABBannerSummary,
	resolveIABCopy,
} from '@inth/sdk/engine';
import type {
	ConsentPresentation,
	IABTranslations,
	KernelIABState,
} from '@inth/sdk/engine';
import type { Translations } from '@inth/sdk/translations';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { AllThemeKeys, Theme } from '@inth/sdk/ui/theme';
import { getTextDirection } from '@inth/sdk/ui/utils';

import type { IABPromptClassNames } from './banner-class-names.model';
import { joinClasses } from './banner-class-names.model';
import { resolveSlotBinding } from './theme-slots.model';

const IAB_POSITION = 'bottom-left';

/** An action on the IAB banner. */
export type IABAction = 'reject' | 'accept' | 'customize';

/** The `<IABConsentBanner />` props that shape its markup. */
export interface IABPromptProps {
	/** Which action leads, and so takes the primary button style. */
	primaryButton?: IABAction;
	/** Ship the DOM without the bundled stylesheet's class names. */
	noStyle?: boolean;
	/**
	 * Skip the entry animation. Defaults to the integration's
	 * `disableAnimation`.
	 */
	disableAnimation?: boolean;
	/** Extra class on the banner root. */
	class?: string;
	/** Drop the "Consent by" tag. */
	hideBranding?: boolean;
	/**
	 * Block the page while the banner shows: a backdrop, scroll lock and
	 * focus trap. An explicit `presentation.prompt.blockUntilChoice` wins
	 * over it.
	 */
	scrollLock?: boolean;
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

/** Everything the IAB banner markup needs. */
export interface IABPromptModel {
	canRender: boolean;
	vendorListReady: boolean;
	blocking: boolean;
	textDirection: 'ltr' | 'rtl';
	language: string | undefined;
	position: string;
	copy: {
		title: string;
		descriptionBefore: string;
		partnersLink: string;
		descriptionAfter: string;
		andMore: string | undefined;
		notice: string;
		securedBy: string;
	};
	displayItems: string[];
	choiceButtons: IABPromptButton[];
	customizeButton: IABPromptButton;
	classes: {
		root: string;
		overlay: string;
		cardShell: string;
		card: string;
		header: string;
		title: string;
		description: string;
		partnersLink: string;
		purposeList: string;
		purposeMore: string;
		notice: string;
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
}

const resolveBannerTranslations = function resolveBannerTranslations(
	bundle: Partial<Translations> | undefined
): IABBannerCopy {
	return {
		iab: resolveIABCopy(bundle),
		securedBy:
			bundle?.common?.securedBy ??
			defaultTranslationConfig.translations.en?.common?.securedBy ??
			'',
	};
};

const resolveBannerCopy = function resolveBannerCopy(
	{ iab, securedBy }: IABBannerCopy,
	summary: IABSummary
): IABPromptModel['copy'] {
	const { banner } = iab;
	return {
		...resolveIABBannerCopy(iab, summary),
		notice: `${banner.legitimateInterestNotice} ${banner.scopeServiceSpecific}`,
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

const resolveIABClasses = function resolveIABClasses(
	classNames: IABPromptClassNames,
	props: IABPromptProps,
	theme: Theme | undefined,
	disableAnimation: boolean
): Pick<IABPromptModel, 'classes' | 'styles'> {
	const { actions, button, iabBanner } = classNames;
	const noStyle = props.noStyle === true;
	const cls = (...names: (string | undefined)[]): string =>
		noStyle ? '' : joinClasses(...names);
	const entering = (name: string | undefined) =>
		disableAnimation ? undefined : name;
	const classes: IABPromptModel['classes'] = {
		actionGroup: cls(actions.actionGroup),
		button: cls(button.button),
		card: cls(iabBanner.card),
		cardShell: cls(iabBanner.cardShell),
		description: cls(iabBanner.description),
		footer: cls(actions.actionRoot, iabBanner.footer),
		header: cls(iabBanner.header),
		notice: cls(iabBanner.legitimateInterestNotice),
		overlay: cls(
			iabBanner.overlay,
			iabBanner.overlayVisible,
			entering(iabBanner.overlayEntering)
		),
		partnersLink: cls(iabBanner.partnersLink),
		purposeList: cls(iabBanner.purposeList),
		purposeMore: cls(iabBanner.purposeMore),
		root: cls(
			iabBanner.root,
			iabBanner.bannerVisible,
			entering(iabBanner.bannerEntering)
		),
		title: cls(iabBanner.title),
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
	};
	const label = labels[action];
	// The buttons take their look the way the standard banner's do: from the
	// theme, which carries a published policy's button style, then from
	// which one leads.
	const appearance = resolveActionAppearance(
		theme,
		action,
		action === (props.primaryButton ?? 'customize')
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
 * Resolve the IAB banner's copy, summary, buttons and class names.
 */
export const resolveIABPromptModel = function resolveIABPromptModel(
	input: IABPromptModelInput
): IABPromptModel {
	const { iabState, isIabPolicy, props } = input;
	const blocking =
		input.presentation?.prompt?.blockUntilChoice ?? props.scrollLock ?? false;
	const summary = resolveIABBannerSummary(
		iabState?.enabled === false ? null : iabState
	);
	const translations = resolveBannerTranslations(input.translations);
	const textDirection = getTextDirection(input.language);
	const classesAndStyles = resolveIABClasses(
		input.classNames,
		props,
		input.theme,
		props.disableAnimation ?? input.disableAnimation ?? false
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
		blocking,
		canRender: isIabPolicy && summary.isReady,
		choiceButtons: (['reject', 'accept'] as const).map(button),
		...classesAndStyles,
		copy: resolveBannerCopy(translations, summary),
		customizeButton: button('customize'),
		displayItems: [...summary.displayItems],
		language: input.language,
		position: IAB_POSITION,
		textDirection,
		vendorListReady: summary.isReady,
	};
};
