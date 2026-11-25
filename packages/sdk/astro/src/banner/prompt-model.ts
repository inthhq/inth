/**
 * What the consent banner shows for a snapshot.
 *
 * `prompt.astro` renders this on the server. The browser renders the same
 * model when the server could not: a prerendered page in hosted or
 * manifest mode, where only the visitor's own `/v1/consent/init` can say which policy
 * applies. Keeping the decisions here means the two renderings cannot
 * drift apart.
 */

import {
	actionAppearanceFromTheme,
	defaultTranslationConfig,
	resolveActionLabels,
	resolveConsentPresentation,
	resolvePreferenceControlLabels,
	resolvePromptCopy,
} from '@inth/sdk/engine';
import type {
	ConsentPresentation,
	ConsentSnapshot,
	LegalLinks,
	PresentationAction,
} from '@inth/sdk/engine';
import type { Translations } from '@inth/sdk/translations';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { AllThemeKeys, Theme } from '@inth/sdk/ui/theme';
import { getTextDirection, resolveLegalLinkEntries } from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import { isLocked, NOTICE_SLOTS } from '@inth/sdk/ui/utils/envelope-surface';
import type {
	CarrierId,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import type { PromptClassNames } from './class-names';
import { resolveSlotBinding } from './theme-slots';

/** The `<ConsentBanner />` props that shape its markup. */
export interface PromptProps {
	/** Override the banner heading. */
	title?: string;
	/** Override the banner body copy. */
	description?: string;
	/** Override the reject button label. */
	rejectButtonText?: string;
	/** Override the accept button label. */
	acceptButtonText?: string;
	/** Override the notice acknowledgement label. */
	dismissButtonText?: string;
	/** Override the customize button label. */
	customizeButtonText?: string;
	/** Ship the DOM without the bundled stylesheet's class names. */
	noStyle?: boolean;
	/**
	 * Skip the entry animation. Defaults to the integration's
	 * `disableAnimation`.
	 */
	disableAnimation?: boolean;
	/** Extra class on the banner root. */
	class?: string;
	/** Drop the "Secured by" tag. */
	hideBranding?: boolean;
	/** Which legal links to render inline. `null` renders none. */
	legalLinks?: (keyof LegalLinks)[] | null;
}

/** Input for {@link resolvePromptModel}. */
export interface PromptModelInput {
	snapshot: ConsentSnapshot;
	props: PromptProps;
	/** The integration's `presentation` option. */
	presentation?: ConsentPresentation;
	/** The integration's `legalLinks` option. */
	legalLinks?: LegalLinks;
	/** The integration's `theme` option, for `consentActions` and `slots`. */
	theme?: Theme;
	/** The integration's `disableAnimation` option. */
	disableAnimation?: boolean;
	/** The stylesheet class names the markup uses. */
	classNames: PromptClassNames;
}

/** One banner button. */
export interface PromptAction {
	action: string;
	/** Contract 2: the envelope control the button presses. */
	control?: string;
	label: string;
	/** Contract 2: the label's language, when it is not the banner's. */
	lang?: string;
	primary: boolean;
	/** The button's `data-mode`, or `undefined` with `noStyle`. */
	mode: string | undefined;
	/** The button's `data-variant`, or `undefined` with `noStyle`. */
	variant: string | undefined;
	/** The button's classes, with its `buttonPrimary` or `buttonSecondary` slot. */
	className: string;
	/** The button's inline style from that slot. */
	style: string | undefined;
}

/** Everything the banner markup needs. */
export interface PromptModel {
	blocking: boolean;
	direction: string;
	textDirection: 'ltr' | 'rtl';
	language: string | undefined;
	model: string;
	prompt: string | undefined;
	position: string;
	variant: string;
	shouldFill: boolean;
	split: boolean;
	copy: {
		title: string;
		description: string;
		securedBy: string;
	};
	legalLinks: LegalLinkEntry[];
	rights: { right: string; label: string }[];
	actionGroups: PromptAction[][];
	classes: {
		root: string;
		overlay: string;
		cardShell: string;
		card: string;
		header: string;
		title: string;
		description: string;
		footer: string;
		rights: string;
		rightLink: string;
		actionGroup: string;
		button: string;
		legalLink: string;
		/** Contract 2: a first-layer objection switch. */
		switch: string;
		switchTrack: string;
		switchThumb: string;
	};
	/** Inline styles from `theme.slots`, by the same element names. */
	styles: Partial<Record<keyof PromptModel['classes'], string>>;
	/** Contract 2: what the banner renders from a session's envelope. */
	session?: PromptSession;
}

/**
 * An envelope link: in the banner's rights box a first-layer right link
 * (with its status once exercised) or Close; in the required links the
 * settings link, persistent right links, the notice at collection and the
 * signal status line (impl/sdk.md §4.2).
 */
export interface PromptSessionLink {
	control: string;
	kind: 'right' | 'notice' | 'status' | 'close' | 'settings';
	label: string;
	/** The label's language, when it is not the banner's (§5.4). */
	lang?: string;
	/** The notice at collection's page. */
	href?: string;
	/** Shows the CPPA opt-out icon (§4.6). */
	optOutIcon?: boolean;
	/** "Request honored" once the right is exercised. */
	status?: string;
	/** The notice carrier the element is (§4.6 delivery). */
	carrier?: CarrierId;
}

/** Where an envelope link sits, which picks its test id prefix. */
export type PromptSessionPlace = 'banner' | 'required';

/** A first-layer objection switch. */
export interface PromptSessionSwitch {
	control: string;
	label: string;
	lang?: string;
	checked: boolean;
	disabled: boolean;
	carrier: CarrierId;
}

export interface PromptSession {
	/** The first layer is open; without it only the required links render. */
	banner: boolean;
	/** The banner envelope's hash, which an early tap must match (§2.5 rule 2). */
	prompt: string | undefined;
	/** `data-container`: the envelope's, or `responsive` for CSS to pick. */
	container: string | undefined;
	/** The banner's own right links and switches, then Close, in its links box. */
	links: PromptSessionLink[];
	switches: PromptSessionSwitch[];
	close: PromptSessionLink | undefined;
	/** The links the envelope requires on every page, whatever chrome shows. */
	required: PromptSessionLink[];
	/** The required links' accessible name, distinct from the settings link's. */
	requiredLabel: string;
	/** The required links' container: the rights box, fixed to the page. */
	requiredClass: string;
	titleLang?: string;
	descriptionLang?: string;
	/** The description is the first layer's carrier; unset without its pack copy. */
	descriptionCarrier?: CarrierId;
	/** The action group holding the `weight: 'equal'` set, which shares one size (§4.6). */
	equalGroup: number | undefined;
	equalClass: string;
	optOutIconClass: string;
	/** `dir` of the surface text. */
	dir: 'ltr' | 'rtl';
}

/**
 * The first defined string, so a prop outranks the bundle and the bundle
 * outranks the English fallback.
 *
 * @param values - Candidates, most specific first.
 * @returns The first defined value, or an empty string.
 */
const firstOf = function firstOf(...values: (string | undefined)[]): string {
	return values.find((value) => value !== undefined) ?? '';
};

/**
 * Join class names, skipping empty ones.
 *
 * @param names - Class names, possibly missing.
 * @returns A space-separated class list.
 */
export const joinClasses = function joinClasses(
	...names: (string | undefined)[]
): string {
	return names.filter(Boolean).join(' ');
};

type TranslationBundle = Partial<Translations>;

/**
 * Button and rights labels: props first, then core's copy order.
 *
 * @param bundle - The snapshot's translations.
 * @returns Labels keyed by action and by right.
 */
const resolveLabels = function resolveLabels(
	bundle: TranslationBundle | undefined,
	props: PromptProps
): { actions: Record<string, string>; rights: Record<string, string> } {
	const actions = resolveActionLabels(bundle);
	return {
		actions: {
			...actions,
			accept: props.acceptButtonText ?? actions.accept,
			customize: props.customizeButtonText ?? actions.customize,
			dismiss: props.dismissButtonText ?? actions.dismiss,
			reject: props.rejectButtonText ?? actions.reject,
		},
		rights: resolvePreferenceControlLabels(bundle),
	};
};

/**
 * Heading and body copy: props first, then core's copy order. A notice
 * prompt explains and points at the opt-out, so it has copy of its own.
 *
 * @param bundle - The snapshot's translations.
 * @param fallback - The English translations.
 * @param snapshot - The snapshot, for its policy prompt.
 */
const resolveCopy = function resolveCopy(
	bundle: TranslationBundle | undefined,
	fallback: TranslationBundle,
	props: PromptProps,
	snapshot: ConsentSnapshot
): PromptModel['copy'] {
	const copy = resolvePromptCopy(bundle, snapshot.policyRule.prompt);
	return {
		description: props.description ?? copy.description,
		securedBy: firstOf(bundle?.common?.securedBy, fallback.common?.securedBy),
		title: props.title ?? copy.title,
	};
};

/** The `theme.slots` key each banner element answers to. */
const PROMPT_SLOTS = {
	actionGroup: 'consentBannerFooterSubGroup',
	card: 'consentBannerCard',
	description: 'consentBannerDescription',
	footer: 'consentBannerFooter',
	header: 'consentBannerHeader',
	overlay: 'consentBannerOverlay',
	rightLink: 'consentBannerRightLink',
	rights: 'consentBannerRights',
	root: 'consentBanner',
	title: 'consentBannerTitle',
} as const satisfies Partial<
	Record<keyof PromptModel['classes'], AllThemeKeys>
>;

/**
 * Class names and inline styles for every element: the stock classes, or
 * none with `noStyle`, then the element's `theme.slots` entry. With
 * `disableAnimation` the entering classes are left out before the slots
 * apply.
 *
 * @param classNames - The stylesheet class maps.
 * @param disableAnimation - Leave out the entering classes, which mark the
 * mount. The stylesheet fades the banner in only when the client also
 * marks a late reveal with `data-entry="late"`.
 * @returns The class list and style for each element.
 */
const resolveClasses = function resolveClasses(
	classNames: PromptClassNames,
	props: PromptProps,
	theme: Theme | undefined,
	disableAnimation: boolean
): Pick<PromptModel, 'classes' | 'styles'> {
	const { actions, banner, button, legalLinks } = classNames;
	const noStyle = props.noStyle === true;
	const cls = (...names: (string | undefined)[]): string =>
		noStyle ? '' : joinClasses(...names);
	const entering = (name: string | undefined) =>
		disableAnimation ? undefined : name;
	const stock: PromptModel['classes'] = {
		actionGroup: cls(actions.actionGroup),
		button: cls(button.button),
		card: cls(banner.card),
		cardShell: cls(banner.cardShell),
		description: cls(banner.description),
		footer: cls(actions.actionRoot, banner.footer),
		header: cls(banner.header),
		// The React, Vue and Svelte legal links take only this stock class.
		legalLink: cls(legalLinks?.legalLink),
		overlay: cls(
			banner.overlay,
			banner.overlayVisible,
			entering(banner.overlayEntering)
		),
		rightLink: cls(banner.rightLink),
		rights: cls(banner.rights),
		root: cls(
			banner.root,
			banner.bannerVisible,
			entering(banner.bannerEntering)
		),
		switch: cls(classNames.switch?.root),
		switchThumb: cls(classNames.switch?.thumb),
		switchTrack: cls(classNames.switch?.track),
		title: cls(banner.title),
	};
	const classes = { ...stock };
	const styles: PromptModel['styles'] = {};
	for (const [name, key] of Object.entries(PROMPT_SLOTS) as [
		keyof typeof PROMPT_SLOTS,
		AllThemeKeys,
	][]) {
		const binding = resolveSlotBinding(theme, key, stock[name]);
		classes[name] = binding.class;
		styles[name] = binding.style;
	}
	// The `class` prop goes last, as the component's own override.
	classes.root = joinClasses(classes.root, props.class);
	return { classes, styles };
};

/** One footer button, with its `consentActions` appearance and button slot. */
const promptAction = function promptAction(
	action: PresentationAction,
	label: string,
	primary: boolean,
	theme: Theme | undefined,
	props: PromptProps,
	buttonClass: string
): PromptAction {
	const style = props.noStyle
		? undefined
		: resolveActionAppearance(theme, action, primary);
	const slot = resolveSlotBinding(
		theme,
		primary ? 'buttonPrimary' : 'buttonSecondary',
		buttonClass
	);
	return {
		action,
		className: slot.class,
		label,
		mode: style?.mode,
		primary,
		style: slot.style,
		variant: style?.variant,
	};
};

/**
 * Resolve the banner's copy, actions, layout and class names.
 *
 * @param input - The snapshot, the component props and the site options.
 */
export const resolvePromptModel = function resolvePromptModel(
	input: PromptModelInput
): PromptModel {
	const { snapshot, props } = input;
	const fallback = defaultTranslationConfig.translations
		.en as TranslationBundle;
	const bundle = snapshot.translations?.translations as
		| TranslationBundle
		| undefined;
	const labels = resolveLabels(bundle, props);
	const textDirection = getTextDirection(snapshot.translations?.language);

	// Same policy-driven action resolution the Svelte and React banners use,
	// so an opt-out or IAB policy produces the same buttons in the same order.
	const presentation = resolveConsentPresentation({
		actionAppearance: actionAppearanceFromTheme(input.theme),
		policy: snapshot.policyRule,
		presentation: input.presentation,
		surface: 'prompt',
	});
	const {
		actionGroups,
		blocking,
		direction,
		primaryActions,
		shouldFillActions: shouldFill,
		preferenceControls,
		variant,
	} = presentation;

	const { position } = presentation;

	const classesAndStyles = resolveClasses(
		input.classNames,
		props,
		input.theme,
		props.disableAnimation ?? input.disableAnimation ?? false
	);
	return {
		actionGroups: actionGroups.map((group) =>
			group.map((action) =>
				promptAction(
					action,
					labels.actions[action] ?? action,
					primaryActions.includes(action),
					input.theme,
					props,
					classesAndStyles.classes.button
				)
			)
		),
		blocking,
		...classesAndStyles,
		copy: resolveCopy(bundle, fallback, props, snapshot),
		direction,
		language: snapshot.translations?.language,
		legalLinks: resolveLegalLinkEntries(
			input.legalLinks,
			props.legalLinks,
			bundle?.legalLinks
		),
		model: snapshot.policyRule.model,
		position,
		prompt:
			snapshot.policyRule.prompt === 'none'
				? undefined
				: snapshot.policyRule.prompt,
		rights: preferenceControls.map((right) => ({
			label: labels.rights[right] ?? right,
			right,
		})),
		shouldFill,
		split: actionGroups.length > 1 && !shouldFill,
		textDirection,
		variant,
	};
};

/** Input for {@link resolveSessionPromptModel}. */
export interface SessionPromptModelInput {
	/** The shared surface controller's state (`@inth/sdk/ui/utils/envelope-controller`). */
	state: SurfaceState;
	props: PromptProps;
	/** The integration's `legalLinks` option. */
	legalLinks?: LegalLinks;
	theme?: Theme;
	disableAnimation?: boolean;
	classNames: PromptClassNames;
}

const PROP_LABELS = {
	accept: 'acceptButtonText',
	customize: 'customizeButtonText',
	dismiss: 'dismissButtonText',
	reject: 'rejectButtonText',
} as const satisfies Partial<Record<PresentationAction, keyof PromptProps>>;

const refusedOverrides = new Set<string>();

/** The text's `lang`, when it is kept in another language than the banner's (§5.4). */
const langOf = (label: SurfaceLabel | null, language: string) =>
	label && label.lang !== language ? label.lang : undefined;

/**
 * A prop over pack text. Locked text comes from the pack only (§4.2): a
 * prop that would replace it is ignored with an error. Otherwise the prop,
 * the pack, then `fallback`.
 */
const overridable = function overridable(
	label: SurfaceLabel | null,
	locked: boolean,
	prop: { name: string; value: string | undefined; what: string },
	fallback: string
): { label: SurfaceLabel | null; text: string } {
	if (locked || label?.locked === true) {
		const key = `${prop.what}:${prop.name}`;
		if (prop.value !== undefined && !refusedOverrides.has(key)) {
			refusedOverrides.add(key);
			console.error(
				`@inth/astro: "${prop.what}" has locked pack wording, so ${prop.name} is ignored.`
			);
		}
		return { label, text: label?.text ?? '' };
	}
	if (prop.value !== undefined) {
		return { label: null, text: prop.value };
	}
	return { label, text: label?.text ?? fallback };
};

/** A footer button's label: a prop, the control's pack slot, then English. */
const footerLabel = function footerLabel(
	state: SurfaceState,
	action: PresentationAction,
	props: PromptProps,
	english: Record<string, string>
): { label: SurfaceLabel | null; text: string } {
	const id = state.banner?.footer.controls[action];
	const control = state.banner?.view.envelope.controls.find((c) => c.id === id);
	const name = PROP_LABELS[action as keyof typeof PROP_LABELS];
	const fallback = english[action] ?? action;
	return overridable(
		control ? state.text.labelOf(control, fallback) : null,
		control !== undefined && isLocked(control, state.text),
		{ name, value: name ? props[name] : undefined, what: id ?? action },
		fallback
	);
};

const linkOf = function linkOf(
	state: SurfaceState,
	control: SurfaceControl,
	kind: PromptSessionLink['kind'],
	extra: Partial<PromptSessionLink> = {},
	fallback?: string
): PromptSessionLink {
	const label = state.text.labelOf(control, fallback);
	return {
		control: control.id,
		kind,
		label: label?.text ?? '',
		lang: langOf(label, state.text.language),
		optOutIcon: control.icon === OPT_OUT_ICON_KIND ? true : undefined,
		...extra,
	};
};

const rightLink = (state: SurfaceState, right: SurfaceControl) =>
	linkOf(state, right, 'right', {
		status:
			(right.exercised?.length ?? 0) > 0 ? state.exercisedText : undefined,
	});

/** The open banner's first-layer right links, objection switches and Close (§4.2). */
const bannerParts = function bannerParts(
	state: SurfaceState
): Pick<PromptSession, 'close' | 'links' | 'switches'> {
	const shown = state.banner;
	if (!shown) {
		return { close: undefined, links: [], switches: [] };
	}
	return {
		close: shown.close
			? linkOf(state, shown.close, 'close', {}, state.closeText)
			: undefined,
		links: shown.rights.map((right) => rightLink(state, right)),
		// The objections' values are the current envelope's.
		switches: shown.objections.map((c) => {
			const label = state.text.labelOf(c);
			return {
				carrier: `objection:${c.id}`,
				checked: c.value === true,
				control: c.id,
				disabled: c.disabled === true,
				label: label?.text ?? '',
				lang: langOf(label, state.text.language),
			};
		}),
	};
};

/**
 * The links required on every page (§4.2): the settings link, rights
 * placed as persistent links with their status, the notice at collection
 * and the signal status line.
 */
const requiredLinks = function requiredLinks(
	state: SurfaceState
): PromptSessionLink[] {
	const { settings, rights, noticeAtCollection, signalStatus } =
		state.persistent;
	return [
		...(settings
			? [linkOf(state, settings, 'settings', { carrier: 'settingsLink' })]
			: []),
		...rights.map((right) => rightLink(state, right)),
		...(noticeAtCollection
			? [
					linkOf(state, noticeAtCollection, 'notice', {
						carrier: 'noticeAtCollection',
						href: state.noticeHref,
					}),
				]
			: []),
		...(signalStatus ? [linkOf(state, signalStatus, 'status')] : []),
	];
};

/** A description prop in place of unlocked notice text is code text: it carries nothing. */
const descriptionCarrier = (
	shown: SurfaceState['banner'],
	label: SurfaceLabel | null
): CarrierId | undefined =>
	shown?.body && label !== null ? 'firstLayer' : undefined;

/** The session parts that follow from the state and props alone. */
const sessionChrome = (
	state: SurfaceState,
	props: PromptProps,
	rightsClass: string
): Pick<
	PromptSession,
	| 'banner'
	| 'container'
	| 'dir'
	| 'equalClass'
	| 'optOutIconClass'
	| 'prompt'
	| 'requiredClass'
	| 'requiredLabel'
> => ({
	banner: state.banner !== null,
	container: state.container ?? undefined,
	dir: state.text.dir,
	equalClass: props.noStyle ? '' : SESSION_CLASSES.equalWeight,
	optOutIconClass: props.noStyle ? '' : SESSION_CLASSES.optOutIcon,
	prompt: state.banner?.view.envelope.hash,
	requiredClass: props.noStyle
		? ''
		: joinClasses(SESSION_CLASSES.persistentLinks, rightsClass),
	requiredLabel: state.persistent.label,
});

/**
 * The open banner's footer buttons. The `weight: 'equal'` set shares the
 * lead action's look, and its group one size rule (§4.6).
 */
const sessionActionGroups = function sessionActionGroups(
	state: SurfaceState,
	props: PromptProps,
	theme: Theme | undefined,
	buttonClass: string,
	english: Record<string, string>
): { actionGroups: PromptAction[][]; equalGroup: number | undefined } {
	const first = state.banner?.footer;
	if (!first) {
		return { actionGroups: [], equalGroup: undefined };
	}
	const [lead] = first.equal;
	const leadStyle =
		lead && !props.noStyle
			? resolveActionAppearance(
					theme,
					lead,
					first.primaryActions.includes(lead)
				)
			: undefined;
	const actionGroups = first.actionGroups.map((group) =>
		group.map((action) => {
			const label = footerLabel(state, action, props, english);
			const button: PromptAction = {
				...promptAction(
					action,
					label.text,
					first.primaryActions.includes(action),
					theme,
					props,
					buttonClass
				),
				control: first.controls[action],
				lang: langOf(label.label, state.text.language),
			};
			if (leadStyle && first.equal.includes(action)) {
				button.mode = leadStyle.mode;
				button.variant = leadStyle.variant;
			}
			return button;
		})
	);
	return {
		actionGroups,
		equalGroup:
			lead === undefined
				? undefined
				: first.actionGroups.findIndex((group) => group.includes(lead)),
	};
};

/**
 * The banner for a contract-2 session: the same markup as
 * {@link resolvePromptModel}, from the envelope by control kind, and the
 * required links beside it. The state comes from the shared surface
 * controller, on the server from its first-paint projection and in the
 * browser from the live session.
 *
 * @returns The model, or `null` while no first layer is open and no link
 * is required.
 */
// oxlint-disable-next-line max-lines-per-function -- One mapping of the surface state onto the banner model.
export const resolveSessionPromptModel = function resolveSessionPromptModel(
	input: SessionPromptModelInput
): PromptModel | null {
	const { state, props } = input;
	const { banner: shown, layout, text } = state;
	const required = requiredLinks(state);
	if (!(layout && state.envelope && (shown || required.length > 0))) {
		return null;
	}
	const fallback = defaultTranslationConfig.translations
		.en as TranslationBundle;
	const english = resolveActionLabels(fallback);
	const { firstLayer } = shown?.view.envelope ?? state.envelope;
	const prompt = firstLayer === 'notice' ? 'notice' : 'choice';
	const copy = resolvePromptCopy(fallback, prompt);
	const classesAndStyles = resolveClasses(
		input.classNames,
		props,
		input.theme,
		props.disableAnimation ?? input.disableAnimation ?? false
	);
	const { actionGroups, equalGroup } = sessionActionGroups(
		state,
		props,
		input.theme,
		classesAndStyles.classes.button,
		english
	);
	const title = overridable(
		shown?.title ?? null,
		false,
		{ name: 'title', value: props.title, what: NOTICE_SLOTS.firstLayerTitle },
		copy.title
	);
	const description = overridable(
		shown?.body ?? null,
		false,
		{
			name: 'description',
			value: props.description,
			what: NOTICE_SLOTS.firstLayerBody,
		},
		copy.description
	);
	return {
		actionGroups,
		blocking: false,
		...classesAndStyles,
		copy: {
			description: description.text,
			securedBy: fallback.common?.securedBy ?? '',
			title: title.text,
		},
		direction: 'row',
		language: text.language,
		legalLinks: shown
			? resolveLegalLinkEntries(
					input.legalLinks,
					props.legalLinks,
					fallback.legalLinks
				)
			: [],
		model: 'contract-2',
		position: layout.position,
		prompt: firstLayer === 'none' ? undefined : prompt,
		rights: [],
		session: {
			...sessionChrome(state, props, classesAndStyles.classes.rights),
			descriptionCarrier: descriptionCarrier(shown, description.label),
			descriptionLang: langOf(description.label, text.language),
			equalGroup,
			required,
			titleLang: langOf(title.label, text.language),
			...bannerParts(state),
		},
		shouldFill: false,
		split: actionGroups.length > 1,
		textDirection: text.dir,
		variant: layout.variant,
	};
};
