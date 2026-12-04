/**
 * What the consent prompt shows for a contract-2 session: the same
 * {@link PromptModel} the Card, Banner and Drawer render, filled from the
 * envelope by control kind (impl/sdk.md §4.2) instead of the contract-1
 * policy, plus the parts only a session has (right links, first-layer
 * objection switches, Close, the required links).
 *
 * The state comes from the shared surface controller
 * (`@inth/sdk/ui/utils/envelope-controller`): on the server from its
 * first-paint projection, in the browser from the live session, so the
 * two renders match.
 *
 * @internal
 */

import { defaultTranslationConfig } from '@inth/sdk/engine';
import type {
	ConsentLayoutOptions,
	ConsentPresentation,
	ConsentSnapshot,
	LegalLinks,
} from '@inth/sdk/engine';
import type { PrivacyChoicesPromptVariant } from '@inth/sdk/surface-state';
import type { Translations } from '@inth/sdk/translations';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { AllThemeKeys, Theme } from '@inth/sdk/ui/theme';
import {
	resolveBrandingTag,
	resolveLegalLinkEntries,
} from '@inth/sdk/ui/utils';
import { warnIgnoredPresentation } from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';
import {
	panelClose,
	panelNoticeAction,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';

import { resolveSlotBinding } from '../banner/theme-slots.model';
import type { PromptClassNames } from './prompt-class-names';
import { containerTypeOf } from './prompt-presentation.model';
import type {
	PartBinding,
	PartName,
	PromptButton,
	PromptOptions,
	PromptProps,
	PromptView,
} from './prompt.model';
import { PART_SLOTS } from './prompt.model';

/**
 * An envelope link in the required links: the settings link, persistent
 * right links, the notice at collection and the signal status line
 * (impl/sdk.md §4.2).
 */
export interface PromptSessionLink {
	control: string;
	kind: 'right' | 'notice' | 'status' | 'settings';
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

/** Text with the language attributes it needs when it is not in the banner's language (§5.4). */
export interface PromptSessionText {
	text: string;
	lang?: string;
	dir?: 'ltr' | 'rtl';
}

/**
 * A notice's own action (contract 1's "Do not sell or share" link, labelled
 * from the pack): it opens the rights in place.
 */
export interface PromptSessionNoticeAction {
	control: string;
	label: PromptSessionText;
	/** `right`: a right link; `settings`: the settings link (Customize). */
	kind: 'right' | 'settings';
}

/** The banner's Close, when the site's presentation offers one: an icon-only ×. */
export interface PromptSessionClose {
	control: string;
	/** Its accessible name, the pack's `control.close`. */
	label: PromptSessionText;
}

/** One footer button, pressing an envelope control. */
export interface PromptSessionAction {
	action: SurfaceAction;
	/** The envelope control it presses; Save commits the draft and has none. */
	control: string | undefined;
	label: string;
	/** The label's language, when it is not the banner's (§5.4). */
	lang?: string;
	/** Its look: the `weight: 'equal'` set shares the lead action's (§4.6). */
	button: PromptButton;
}

/** One footer group, in the envelope's order. */
export interface PromptSessionGroup {
	/** Holds the `weight: 'equal'` set, which shares one size (§4.6). */
	equal: boolean;
	actions: PromptSessionAction[];
}

/** Settings-mode copy and button styling when the banner is reopened as settings. */
export interface PromptSessionSettings {
	title: string;
	intro: string | null;
	done: string;
	closeLabel: string;
	/** EU-style settings offer Save; US-style apply immediately and show Done. */
	hasSave: boolean;
	doneButton: PromptButton;
}

/** The parts of the prompt only a contract-2 session has. */
export interface PromptSession {
	/** The first layer is open; without it only the required links render. */
	banner: boolean;
	/** Settings-mode copy and structure when reopened. */
	settings: PromptSessionSettings;
	/** The banner envelope's hash, which an early tap must match (§2.5 rule 2). */
	prompt: string | undefined;
	/**
	 * `data-container`: the envelope's container as placed on desktop
	 * (`card-start`, `banner-bottom`, `drawer-end`…), from the project
	 * config; host props never change it.
	 */
	container: string | undefined;
	/** The page status line's text after a choice and on Customize (`announce.*`). */
	announcements: { saved: string; rejected: string; expanded: string };
	/**
	 * The footers: the first layer's while the choices are folded, the
	 * settings' once Customize opened them in place.
	 */
	footers: { first: PromptSessionGroup[]; settings: PromptSessionGroup[] };
	/** A notice's action, which opens the rights in place; `null` for a choice. */
	noticeAction: PromptSessionNoticeAction | null;
	/** The × in the banner's corner, only when the site's presentation asks for it. */
	close: PromptSessionClose | null;
	/** The links the envelope requires on every page, whatever chrome shows. */
	required: PromptSessionLink[];
	/** The required links' accessible name, distinct from the settings link's. */
	requiredLabel: string;
	titleLang?: string;
	descriptionLang?: string;
	/** The description is the first layer's carrier; unset without its pack copy. */
	descriptionCarrier?: CarrierId;
	/** The surface text's language, for the required links' `lang`. */
	language: string;
	/** `dir` of the surface text. */
	dir: 'ltr' | 'rtl';
	/** Class names, empty under `noStyle` (the opt-out icon's stays, as React's). */
	classes: {
		equal: string;
		optOutIcon: string;
		required: string;
	};
}

/** A prompt model with its session parts. */
export type SessionPromptModel = PromptView & { session: PromptSession };

/** Input for {@link resolveSessionPromptModel}. */
export interface SessionPromptModelInput {
	/** The shared surface controller's state. */
	state: SurfaceState;
	props: PromptProps;
	options: PromptOptions;
	classNames: PromptClassNames;
	/** The page's branding, for the "Consent by" tag. */
	branding?: ConsentSnapshot['branding'];
	/** The page's host name, for the tag's `?ref=`. */
	hostname?: string;
	/**
	 * The session's legal link URLs (`/init`'s `legalLinks`), which win
	 * over the host's.
	 */
	sessionLegalLinks?: Readonly<Record<string, string>>;
	/** Whether the banner is reopened as settings (even when no first layer is owed). */
	reopened?: boolean;
}

type TranslationBundle = Partial<Translations>;

/**
 * Host text props a contract-2 session ignores: every word comes from the
 * policy pack, and a site changes it through its project wording.
 */
const HOST_TEXT_PROPS = [
	'title',
	'description',
	'acceptButtonText',
	'rejectButtonText',
	'customizeButtonText',
	'dismissButtonText',
] as const satisfies readonly (keyof PromptProps)[];

/** The pack slot each legal link reads its label from. */
const LEGAL_LINK_SLOTS: Partial<Record<keyof LegalLinks, SurfaceSlot>> = {
	cookiePolicy: 'link.cookie-policy',
	privacyPolicy: 'link.privacy-policy',
};

const warnedProps = new Set<string>();

const isProduction = (): boolean => {
	try {
		return process.env.NODE_ENV === 'production';
	} catch {
		return false;
	}
};

/** One development warning per host text prop a contract-2 prompt was given. */
const warnHostText = function warnHostText(props: PromptProps): void {
	for (const name of HOST_TEXT_PROPS) {
		if (props[name] === undefined || warnedProps.has(name) || isProduction()) {
			continue;
		}
		warnedProps.add(name);
		console.warn(
			`[inth] ConsentBanner's \`${name}\` is ignored under a contract-2 session: every word comes from the policy pack. Change it with the project's wording instead.`
		);
	}
};

const join = (...names: (string | undefined)[]): string =>
	names.filter(Boolean).join(' ');

/**
 * @deprecated Ignored on the policies session: the envelope decides the
 * container, edge style and page blocking. Logs a one-time development
 * warning when any of them is passed, and returns `undefined`.
 */
export const sessionPresentation = function sessionPresentation(
	presentation: ConsentPresentation | undefined
): ConsentLayoutOptions | undefined {
	warnIgnoredPresentation(presentation?.prompt);
	return undefined;
};

/** The text's `lang`, when it is kept in another language than the banner's (§5.4). */
const langOf = (label: SurfaceLabel | null, language: string) =>
	label && label.lang !== language ? label.lang : undefined;

const linkOf = function linkOf(
	state: SurfaceState,
	control: SurfaceControl,
	kind: PromptSessionLink['kind'],
	extra: Partial<PromptSessionLink> = {}
): PromptSessionLink {
	const label = state.text.persistentLinkLabelOf(control);
	return {
		control: control.id,
		kind,
		label: label?.text ?? '',
		lang: langOf(label, state.text.language),
		optOutIcon: control.icon === OPT_OUT_ICON_KIND ? true : undefined,
		...extra,
	};
};

// A persistent right link carries the CPPA opt-out icon in every region.
const rightLink = (state: SurfaceState, right: SurfaceControl) =>
	linkOf(state, right, 'right', {
		optOutIcon: true,
		status:
			(right.exercised?.length ?? 0) > 0 ? state.exercisedText : undefined,
	});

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

const SYNTHESIZED_ACTION_SLOTS: Partial<Record<SurfaceAction, SurfaceSlot>> = {
	accept: 'control.accept-all',
	reject: 'control.reject-all',
	save: 'control.save',
};

/**
 * A footer button's label, from the pack only: its control's slot
 * (`control.<id>`), or the pack's stock slot for synthesized settings actions
 * (`control.save`, `control.accept-all`, `control.reject-all`).
 */
const footerLabel = function footerLabel(
	state: SurfaceState,
	layer: 'first' | 'settings',
	action: SurfaceAction
): SurfaceLabel | null {
	const footer = layer === 'first' ? state.first : state.settings;
	const envelope =
		layer === 'first' ? state.banner?.view.envelope : state.envelope;
	const id = footer?.controls[action];
	const control = envelope?.controls.find((c) => c.id === id);
	if (control) {
		return state.text.labelOf(control);
	}
	const fallbackSlot = SYNTHESIZED_ACTION_SLOTS[action];
	return fallbackSlot ? state.text.uiOf(fallbackSlot) : null;
};

/** One stock consent button's class, style and appearance. */
const buttonFor = function buttonFor(
	theme: Theme | undefined,
	classNames: PromptClassNames,
	noStyle: boolean,
	action: SurfaceAction,
	primary: boolean,
	slot?: AllThemeKeys
): PromptButton {
	const appearance = resolveActionAppearance(theme, action, primary);
	const fallbackSlot: AllThemeKeys =
		appearance.variant === 'primary' ? 'buttonPrimary' : 'buttonSecondary';
	const resolvedSlot: AllThemeKeys =
		slot && theme?.slots?.[slot] !== undefined ? slot : fallbackSlot;
	const binding = resolveSlotBinding(
		theme,
		resolvedSlot,
		noStyle ? '' : join(classNames.button.button)
	);
	return {
		class: binding.class || undefined,
		mode: noStyle ? undefined : appearance.mode,
		style: binding.style,
		variant: noStyle ? undefined : appearance.variant,
	};
};

/** As React's prompt: a notice, else a choice. */
const variantOf = (
	firstLayer: string | undefined
): PrivacyChoicesPromptVariant =>
	firstLayer === 'notice' ? 'notice' : 'choice';

/** Stock classes plus `theme.slots`, by element, as the contract-1 model binds them. */
const bindParts = function bindParts(
	classNames: PromptClassNames,
	presentation: ReturnType<typeof containerTypeOf>,
	props: PromptProps,
	theme: Theme | undefined
): Record<PartName, PartBinding> {
	const presentationClasses = classNames[presentation];
	const { surface } = classNames;
	const noStyle = props.noStyle === true;
	const stock: Record<PartName, string> = {
		actionGroup: join(surface.actionGroup, presentationClasses.actionGroup),
		barActions: join(presentationClasses.actions),
		barText: join(presentationClasses.text),
		barTitle: join(surface.visuallyHidden),
		body: join(presentationClasses.body),
		card: join(surface.card, presentationClasses.card),
		description: join(surface.description),
		expand: join(classNames.expand.panel),
		footer: join(surface.footer, presentationClasses.footer),
		header: join(surface.head, presentationClasses.head),
		overlay: join(surface.scrim),
		rightLink: join(surface.rightLink),
		root: join(surface.root, presentationClasses.root),
		shell: join(surface.shell, presentationClasses.shell),
		title: join(surface.title),
	};
	const parts = {} as Record<PartName, PartBinding>;
	for (const name of Object.keys(stock) as PartName[]) {
		const slot = PART_SLOTS[name];
		const base = noStyle ? '' : stock[name];
		const binding = slot
			? resolveSlotBinding(theme, slot, base)
			: { class: base, style: undefined };
		parts[name] = { class: binding.class || undefined, style: binding.style };
	}
	if (props.class) {
		parts.root = { ...parts.root, class: join(parts.root.class, props.class) };
	}
	return parts;
};

/** The "Consent by" tag. Only the Inth backend hides it (`branding: 'none'`). */
const tagOf = function tagOf(
	input: SessionPromptModelInput,
	classNames: PromptClassNames,
	presentation: ReturnType<typeof containerTypeOf>
): PromptView['tag'] {
	if (input.branding === undefined || input.branding === 'none') {
		return null;
	}
	const branding = resolveBrandingTag({
		branding: input.branding,
		hostname: input.hostname,
		styles: {},
		surface: 'banner',
	});
	if (!branding) {
		return null;
	}
	const english = defaultTranslationConfig.translations.en as TranslationBundle;
	return {
		brand: branding.brand,
		className: join(classNames.surface.tag, classNames[presentation].tag),
		href: branding.href,
		securedBy: english.common?.securedBy ?? 'Consent by',
	};
};

/** What one footer layer's buttons need besides the state. */
interface FooterContext {
	state: SurfaceState;
	props: PromptProps;
	theme: Theme | undefined;
	classNames: PromptClassNames;
}

/**
 * One footer layer in the envelope's groups. The first layer keeps
 * Customize and leaves Save out; settings leave Customize out, since the
 * choices are already open.
 */
const footerGroups = function footerGroups(
	context: FooterContext,
	layer: 'first' | 'settings'
): PromptSessionGroup[] {
	const { state, props, theme, classNames } = context;
	const footer = layer === 'first' ? state.first : state.settings;
	if (!footer) {
		return [];
	}
	const noStyle = props.noStyle === true;
	const lead =
		footer.equal.find((action) => action !== 'accept') ?? footer.equal[0];
	const envelope =
		layer === 'first' ? state.banner?.view.envelope : state.envelope;
	const skip: SurfaceAction = layer === 'first' ? 'save' : 'customize';
	return footer.actionGroups
		.map((group) => {
			const actions = group
				.filter((action) => action !== skip)
				.map((action): PromptSessionAction => {
					const label = footerLabel(state, layer, action);
					const look =
						lead !== undefined && footer.equal.includes(action) ? lead : action;
					return {
						action,
						button: buttonFor(
							theme,
							classNames,
							noStyle,
							look,
							footer.primaryActions.includes(look),
							action === 'save' ? 'consentBannerSaveButton' : undefined
						),
						// Save commits the draft; it is no envelope control of its own.
						control: envelope?.controls.some(
							(c) => c.id === footer.controls[action]
						)
							? footer.controls[action]
							: undefined,
						label: label?.text ?? '',
						lang: langOf(label, state.text.language),
					};
				});
			return {
				actions,
				equal: group.some((action) => footer.equal.includes(action)),
			};
		})
		.filter((group) => group.actions.length > 0);
};

/**
 * The legal links after the description, labelled from the pack
 * (`link.privacy-policy`, `link.cookie-policy`). A link with no pack slot
 * shows nothing rather than SDK copy.
 */
const legalLinksOf = function legalLinksOf(
	state: SurfaceState,
	props: PromptProps,
	options: PromptOptions,
	sessionLinks: Readonly<Record<string, string>>
) {
	const keys =
		props.legalLinks === undefined
			? (['privacyPolicy', 'cookiePolicy'] as const)
			: props.legalLinks;
	const shown = (keys ?? []).filter((key) => LEGAL_LINK_SLOTS[key]);
	const labels: Partial<Record<keyof LegalLinks, string>> = {};
	const configured: LegalLinks = {};
	for (const key of shown) {
		const link = options.legalLinks?.[key];
		// The session's URL (`/init`), else the host's.
		const href = sessionLinks[key] ?? link?.href;
		if (href) {
			labels[key] = state.text.ui(LEGAL_LINK_SLOTS[key] as SurfaceSlot);
			// The host's `label` is SDK-side text; the pack's wins (§4.2).
			configured[key] = { ...link, href, label: labels[key] };
		}
	}
	return {
		// The collapsed Banner's sentence ends with the privacy policy alone.
		bar: resolveLegalLinkEntries(
			configured,
			shown.filter((key) => key === 'privacyPolicy'),
			labels
		),
		card: resolveLegalLinkEntries(configured, shown, labels),
	};
};

/**
 * The prompt for a contract-2 session: the Card, Banner or Drawer the
 * envelope's container resolves to (`state.layout`), every word from the
 * pack's wording, its footer from the envelope by control kind, and the
 * session parts beside them. Host text props and the host's container do
 * not change it.
 *
 * @returns The model, or `null` while no first layer is open and no link
 * is required.
 */
// oxlint-disable-next-line max-lines-per-function, complexity -- One mapping of the surface state onto the prompt model.
export const resolveSessionPromptModel = function resolveSessionPromptModel(
	input: SessionPromptModelInput
): SessionPromptModel | null {
	const { state, props, options, classNames } = input;
	const { banner: shown, layout, text } = state;
	const required = requiredLinks(state);
	if (
		!(
			layout &&
			state.envelope &&
			(shown || input.reopened || required.length > 0)
		)
	) {
		return null;
	}
	warnHostText(props);
	const { theme } = options;
	const noStyle = props.noStyle === true;
	const { firstLayer } = shown?.view.envelope ?? state.envelope;
	const variant = variantOf(firstLayer);
	const presentation = containerTypeOf(layout);
	const parts = bindParts(classNames, presentation, props, theme);

	const context: FooterContext = { classNames, props, state, theme };
	const footers = {
		first: footerGroups(context, 'first'),
		settings: footerGroups(context, 'settings'),
	};
	const labelOf = (action: SurfaceAction) =>
		footers.first
			.flatMap((group) => group.actions)
			.find((entry) => entry.action === action)?.label ?? '';
	const buttons = {} as PromptView['buttons'];
	for (const action of [
		'accept',
		'customize',
		'dismiss',
		'reject',
		'save',
	] as const) {
		buttons[action] = buttonFor(
			theme,
			classNames,
			noStyle,
			action,
			state.first?.primaryActions.includes(action) ?? false,
			action === 'save' ? 'consentBannerSaveButton' : undefined
		);
	}

	const title = shown?.title ?? null;
	const description = shown?.body ?? null;
	const links =
		shown || input.reopened
			? legalLinksOf(state, props, options, input.sessionLegalLinks ?? {})
			: { bar: [], card: [] };
	const notice = panelNoticeAction(state);
	const close = panelClose(state);
	const settingsHasSave =
		state.settings?.orderedActions.includes('save') === true;
	const rightLocked = state.rightEntries.some(
		({ control }) =>
			control.disabled === true && state.text.noteOf(control) !== null
	);
	const settings: PromptSessionSettings = {
		closeLabel: text.ui('dialog.close'),
		done: text.ui('dialog.done'),
		doneButton: buttonFor(theme, classNames, noStyle, 'save', true),
		hasSave: settingsHasSave,
		intro: !settingsHasSave && rightLocked ? null : text.ui('dialog.intro'),
		title: text.ui('dialog.title'),
	};

	return {
		barLinks: links.bar,
		bundle: 'all',
		buttons,
		classNames,
		container: layout,
		disableAnimation:
			props.disableAnimation ?? options.disableAnimation ?? false,
		gpc: false,
		labels: {
			accept: labelOf('accept'),
			acceptExpanded: labelOf('accept'),
			barDescription: description?.text ?? '',
			description: description?.text ?? '',
			expand: labelOf('customize'),
			expandBar: labelOf('customize'),
			ok: labelOf('dismiss'),
			reject: labelOf('reject'),
			rejectExpanded: labelOf('reject'),
			save: text.ui('control.save'),
			title: title?.text ?? '',
		},
		links: links.card,
		noStyle,
		parts,
		presentation,
		// No contract-1 model: the early-tap script records the envelope's
		// hash instead (§2.5).
		rule: {
			model: '',
			prompt: shown?.view.envelope.hash ?? '',
		},
		session: {
			announcements: {
				expanded: text.ui('announce.expanded'),
				rejected: text.ui('announce.rejected'),
				saved: text.ui('announce.saved'),
			},
			banner: shown !== null,
			classes: {
				equal: noStyle ? '' : SESSION_CLASSES.equalWeight,
				optOutIcon: SESSION_CLASSES.optOutIcon,
				required: noStyle ? '' : SESSION_CLASSES.persistentLinks,
			},
			close: close
				? { control: close.control.id, label: { ...close.label } }
				: null,
			container: layout.desktop.placement,
			descriptionCarrier: description ? 'firstLayer' : undefined,
			descriptionLang: langOf(description, text.language),
			dir: text.dir,
			footers,
			language: text.language,
			noticeAction: notice
				? {
						control: notice.control.id,
						kind: notice.kind,
						label: { ...notice.label },
					}
				: null,
			prompt: shown?.view.envelope.hash,
			required,
			requiredLabel: state.persistent.label,
			settings,
			titleLang: langOf(title, text.language),
		},
		tag: tagOf(input, classNames, presentation),
		textDirection: text.dir,
		variant,
	};
};
