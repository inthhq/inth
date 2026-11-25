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
} from '@inth/sdk/engine';
import { resolvePrivacyChoicesBannerCopy } from '@inth/sdk/surface-state';
import type {
	PrivacyChoicesBannerCopy,
	PrivacyChoicesPromptVariant,
} from '@inth/sdk/surface-state';
import type { Translations } from '@inth/sdk/translations';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { AllThemeKeys, Theme } from '@inth/sdk/ui/theme';
import {
	resolveBrandingTag,
	resolveLegalLinkEntries,
} from '@inth/sdk/ui/utils';
import type {
	SurfaceRowView,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import { isLocked, NOTICE_SLOTS } from '@inth/sdk/ui/utils/envelope-surface';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import { resolveSlotBinding } from '../banner/theme-slots.model';
import type { PromptClassNames } from './prompt-class-names';
import { containerTypeOf } from './prompt-presentation.model';
import type {
	PartBinding,
	PartName,
	PromptButton,
	PromptModel,
	PromptOptions,
	PromptProps,
} from './prompt.model';
import { PART_SLOTS } from './prompt.model';

/**
 * An envelope link: in the banner's links box a first-layer right link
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

/** A first-layer objection switch. */
export interface PromptSessionSwitch {
	control: string;
	label: string;
	lang?: string;
	checked: boolean;
	disabled: boolean;
	carrier: CarrierId;
}

/** One footer button, pressing an envelope control. */
export interface PromptSessionAction {
	action: SurfaceAction;
	/** The envelope control it presses; Save commits the draft and has none. */
	control: string | undefined;
	label: string;
	/** Customize's shorter label on the collapsed Banner. */
	barLabel?: string;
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

/** The parts of the prompt only a contract-2 session has. */
export interface PromptSession {
	/** The first layer is open; without it only the required links render. */
	banner: boolean;
	/** The banner envelope's hash, which an early tap must match (§2.5 rule 2). */
	prompt: string | undefined;
	/** `data-container`: the envelope's, `responsive` included. */
	container: string | undefined;
	/**
	 * The footers: the first layer's while the choices are folded, the
	 * settings' once Customize opened them in place.
	 */
	footers: { first: PromptSessionGroup[]; settings: PromptSessionGroup[] };
	/** The settings rows the choices show in place. */
	rows: readonly SurfaceRowView[];
	/** Shown above the rows after core refused a stale view. */
	staleNote: string | undefined;
	/** The policy's rights, on each right link as `data-inth-rights`. */
	rights: string;
	/** The banner's own right links and switches, then Close, in its links box. */
	links: PromptSessionLink[];
	switches: PromptSessionSwitch[];
	close: PromptSessionLink | undefined;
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
		/** A first-layer objection switch: root, track, thumb. */
		objection: { root: string; track: string; thumb: string };
	};
}

/** A prompt model with its session parts. */
export type SessionPromptModel = PromptModel & { session: PromptSession };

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
	/** The policy's rights, which right links carry as `data-inth-rights`. */
	rights?: readonly string[];
}

type TranslationBundle = Partial<Translations>;

const PROP_LABELS = {
	accept: 'acceptButtonText',
	customize: 'customizeButtonText',
	dismiss: 'dismissButtonText',
	reject: 'rejectButtonText',
} as const satisfies Partial<Record<SurfaceAction, keyof PromptProps>>;

const refusedOverrides = new Set<string>();

const join = (...names: (string | undefined)[]): string =>
	names.filter(Boolean).join(' ');

/**
 * The host presentation the controller lays the banner out with: the
 * integration's `presentation.prompt` container, edge style and blocking,
 * the same options contract 1 takes.
 */
export const sessionPresentation = function sessionPresentation(
	presentation: ConsentPresentation | undefined
): ConsentLayoutOptions | undefined {
	const prompt = presentation?.prompt;
	if (!prompt) {
		return undefined;
	}
	const { container, edgeStyle, blockUntilChoice } = prompt;
	return { blockUntilChoice, container, edgeStyle };
};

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

/**
 * A footer button's label: the pack's while its control is locked, else a
 * prop, the control's pack text, the wording's action label, then the
 * stock copy, as React's session button reads it.
 */
const footerLabel = function footerLabel(
	state: SurfaceState,
	layer: 'first' | 'settings',
	action: SurfaceAction,
	props: PromptProps,
	fallback: string
): { label: SurfaceLabel | null; text: string } {
	const footer = layer === 'first' ? state.first : state.settings;
	const envelope =
		layer === 'first' ? state.banner?.view.envelope : state.envelope;
	const id = footer?.controls[action];
	const control = envelope?.controls.find((c) => c.id === id);
	const name = PROP_LABELS[action as keyof typeof PROP_LABELS];
	const wording = state.labels[action] ?? fallback;
	return overridable(
		control ? state.text.labelOf(control, wording) : null,
		control !== undefined && isLocked(control, state.text),
		{ name, value: name ? props[name] : undefined, what: id ?? action },
		wording
	);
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
	const binding = resolveSlotBinding(
		theme,
		slot ??
			(appearance.variant === 'primary' ? 'buttonPrimary' : 'buttonSecondary'),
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

/** The "Consent by" tag, as the contract-1 model resolves it. */
const tagOf = function tagOf(
	input: SessionPromptModelInput,
	classNames: PromptClassNames,
	presentation: ReturnType<typeof containerTypeOf>,
	theme: Theme | undefined
): PromptModel['tag'] {
	const { props } = input;
	if (props.hideBranding || input.branding === undefined) {
		return null;
	}
	const branding = resolveBrandingTag({
		branding: input.branding,
		hostname: input.hostname,
		noStyle: true,
		styles: {},
		surface: 'banner',
	});
	if (!branding) {
		return null;
	}
	const binding = resolveSlotBinding(
		theme,
		'consentBannerTag',
		props.noStyle
			? ''
			: join(classNames.surface.tag, classNames[presentation].tag)
	);
	const english = defaultTranslationConfig.translations.en as TranslationBundle;
	return {
		binding: { class: binding.class || undefined, style: binding.style },
		brand: branding.brand,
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
	copy: PrivacyChoicesBannerCopy;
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
	const { state, props, theme, classNames, copy } = context;
	const footer = layer === 'first' ? state.first : state.settings;
	if (!footer) {
		return [];
	}
	const noStyle = props.noStyle === true;
	const stock: Record<SurfaceAction, string> =
		layer === 'first'
			? {
					accept: copy.accept,
					customize: copy.expand,
					dismiss: copy.ok,
					reject: copy.reject,
					save: copy.save,
				}
			: {
					accept: copy.acceptExpanded,
					customize: copy.expand,
					dismiss: copy.ok,
					reject: copy.rejectExpanded,
					save: copy.save,
				};
	const [lead] = footer.equal;
	const skip: SurfaceAction = layer === 'first' ? 'save' : 'customize';
	return footer.actionGroups
		.map((group) => {
			const actions = group
				.filter((action) => action !== skip)
				.map((action): PromptSessionAction => {
					const label = footerLabel(state, layer, action, props, stock[action]);
					const look =
						lead !== undefined && footer.equal.includes(action) ? lead : action;
					return {
						action,
						barLabel:
							action === 'customize'
								? footerLabel(state, layer, action, props, copy.expandBar).text
								: undefined,
						button: buttonFor(
							theme,
							classNames,
							noStyle,
							look,
							footer.primaryActions.includes(look),
							action === 'save' ? 'consentBannerSaveButton' : undefined
						),
						control: footer.controls[action],
						label: label.text,
						lang: langOf(label.label, state.text.language),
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
 * The prompt for a contract-2 session: the Card, Banner or Drawer the
 * controller's `layout` resolves, its copy and footer from the envelope by
 * control kind, and the session parts beside them.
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
	if (!(layout && state.envelope && (shown || required.length > 0))) {
		return null;
	}
	const { theme } = options;
	const noStyle = props.noStyle === true;
	const english = defaultTranslationConfig.translations.en as TranslationBundle;
	const { firstLayer } = shown?.view.envelope ?? state.envelope;
	const variant = variantOf(firstLayer);
	const copy = resolvePrivacyChoicesBannerCopy(english, {
		bundle: 'all',
		gpc: false,
		variant,
	});
	const presentation = containerTypeOf(layout);
	const parts = bindParts(classNames, presentation, props, theme);

	const context: FooterContext = { classNames, copy, props, state, theme };
	const footers = {
		first: footerGroups(context, 'first'),
		settings: footerGroups(context, 'settings'),
	};
	const labelOf = (action: SurfaceAction) =>
		footers.first
			.flatMap((group) => group.actions)
			.find((entry) => entry.action === action)?.label;
	const buttons = {} as PromptModel['buttons'];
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
	const linkKeys =
		props.legalLinks === undefined
			? (['privacyPolicy', 'cookiePolicy'] as const)
			: props.legalLinks;
	const links = shown
		? resolveLegalLinkEntries(
				options.legalLinks,
				linkKeys ? [...linkKeys] : null,
				english.legalLinks
			)
		: [];

	return {
		barLinks: links.filter((link) => link.key === 'privacyPolicy'),
		bundle: 'all',
		buttons,
		classNames,
		container: layout,
		copy,
		disableAnimation:
			props.disableAnimation ?? options.disableAnimation ?? false,
		gpc: false,
		labels: {
			accept: labelOf('accept') ?? copy.accept,
			acceptExpanded: copy.acceptExpanded,
			barDescription: description.text,
			description: description.text,
			expand: labelOf('customize') ?? copy.expand,
			expandBar: copy.expandBar,
			ok: labelOf('dismiss') ?? copy.ok,
			reject: labelOf('reject') ?? copy.reject,
			rejectExpanded: copy.rejectExpanded,
			title: title.text,
		},
		links,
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
			banner: shown !== null,
			...bannerParts(state),
			classes: {
				equal: noStyle ? '' : SESSION_CLASSES.equalWeight,
				objection: {
					root: noStyle ? '' : join(classNames.switch?.root),
					thumb: noStyle ? '' : join(classNames.switch?.thumb),
					track: noStyle ? '' : join(classNames.switch?.track),
				},
				optOutIcon: SESSION_CLASSES.optOutIcon,
				required: noStyle ? '' : SESSION_CLASSES.persistentLinks,
			},
			container: state.container ?? undefined,
			descriptionCarrier:
				shown?.body && description.label !== null ? 'firstLayer' : undefined,
			descriptionLang: langOf(description.label, text.language),
			dir: text.dir,
			footers,
			language: text.language,
			prompt: shown?.view.envelope.hash,
			required,
			requiredLabel: state.persistent.label,
			rights: (input.rights ?? []).join(' '),
			rows: state.rowViews,
			staleNote: state.staleNote,
			titleLang: langOf(title.label, text.language),
		},
		summaryGroups: [],
		tag: tagOf(input, classNames, presentation, theme),
		textDirection: text.dir,
		variant,
	};
};
