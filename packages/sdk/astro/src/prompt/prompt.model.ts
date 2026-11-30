/**
 * Shared prompt types and slot mapping for the consent prompt (Card, Banner,
 * or Drawer).
 *
 * @internal
 */

import type {
	ConsentExperiment,
	ConsentPresentation,
	LegalLinks,
} from '@inth/sdk/engine';
import type {
	PrivacyChoicesPromptVariant,
	RightsBundle,
} from '@inth/sdk/surface-state';
import type { AllThemeKeys, Theme } from '@inth/sdk/ui/theme';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';

import type { PromptClassNames } from './prompt-class-names';
import type {
	PromptContainerType,
	PromptLayouts,
} from './prompt-presentation.model';
import type { PromptSession } from './session-prompt.model';

export type {
	PromptContainerType,
	PromptLayouts,
} from './prompt-presentation.model';

/** The `<ConsentBanner />` props that shape its markup. */
export interface PromptProps {
	/** Ignored under policies (wording comes from the policy). */
	title?: string;
	/** Ignored under policies (wording comes from the policy). */
	description?: string;
	/** Ignored under policies (wording comes from the policy). */
	rejectButtonText?: string;
	/** Ignored under policies (wording comes from the policy). */
	acceptButtonText?: string;
	/** Ignored under policies (wording comes from the policy). */
	dismissButtonText?: string;
	/** Ignored under policies (wording comes from the policy). */
	customizeButtonText?: string;
	/** Ship the DOM without the bundled stylesheet's class names. */
	noStyle?: boolean;
	/**
	 * Skip the entry animation. Defaults to the integration's
	 * `disableAnimation`.
	 */
	disableAnimation?: boolean;
	/** Extra class on the prompt's root. */
	class?: string;
	/** Drop the "Consent by" tag. */
	hideBranding?: boolean;
	/**
	 * Which legal links the prompt shows: the Privacy Policy and the Cookie
	 * Policy by default. `null` shows none.
	 */
	legalLinks?: (keyof LegalLinks)[] | null;
}

/** A class list and inline style for one element. */
export interface PartBinding {
	class: string | undefined;
	style: string | undefined;
}

/** One stock consent button. */
export interface PromptButton extends PartBinding {
	/** `data-variant`, left out with `noStyle`. */
	variant: string | undefined;
	/** `data-mode`, left out with `noStyle`. */
	mode: string | undefined;
}

/**
 * Everything the prompt markup needs besides its live state.
 */
export interface PromptView {
	container: PromptLayouts;
	presentation: PromptContainerType;
	variant: PrivacyChoicesPromptVariant;
	/** The prompt's envelope hash for early-tap matching. */
	rule: { model: string; prompt: string };
	/** `dir` for the root, from the banner's language. */
	textDirection: 'ltr' | 'rtl';
	labels: {
		title: string;
		description: string;
		barDescription: string;
		expand: string;
		expandBar: string;
		reject: string;
		rejectExpanded: string;
		accept: string;
		acceptExpanded: string;
		ok: string;
		save: string;
	};
	links: LegalLinkEntry[];
	barLinks: LegalLinkEntry[];
	bundle: RightsBundle;
	gpc: boolean;
	noStyle: boolean;
	disableAnimation: boolean;
	tag: {
		brand: 'inth' | 'c15t';
		href: string;
		securedBy: string;
		binding: PartBinding;
	} | null;
	parts: Record<PartName, PartBinding>;
	buttons: Record<
		'reject' | 'accept' | 'customize' | 'dismiss' | 'save',
		PromptButton
	>;
	classNames: PromptClassNames;
	session: PromptSession;
}

/** Elements a `theme.slots` key can style. */
export type PartName =
	| 'actionGroup'
	| 'barActions'
	| 'barText'
	| 'barTitle'
	| 'body'
	| 'card'
	| 'description'
	| 'expand'
	| 'footer'
	| 'header'
	| 'overlay'
	| 'rightLink'
	| 'root'
	| 'shell'
	| 'title';

/** The `theme.slots` key each element answers to. */
export const PART_SLOTS: Partial<Record<PartName, AllThemeKeys>> = {
	actionGroup: 'consentBannerFooterSubGroup',
	barActions: 'consentBannerFooter',
	barText: 'consentBannerDescription',
	barTitle: 'consentBannerTitle',
	body: 'consentBannerExpand',
	card: 'consentBannerCard',
	description: 'consentBannerDescription',
	expand: 'consentBannerExpand',
	footer: 'consentBannerFooter',
	header: 'consentBannerHeader',
	overlay: 'consentBannerOverlay',
	rightLink: 'consentBannerRightLink',
	root: 'consentBanner',
	title: 'consentBannerTitle',
};

/** Site options the prompt reads. */
export interface PromptOptions {
	presentation?: ConsentPresentation;
	experiment?: ConsentExperiment;
	legalLinks?: LegalLinks;
	theme?: Theme;
	disableAnimation?: boolean;
}
