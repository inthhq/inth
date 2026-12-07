/**
 * The stock UI's wording as a template set (D14, §10.4, §10.10). Under
 * contract 2 every word the visitor sees comes from the pack's wording: the
 * SDK renders these slots verbatim and has no copy of its own.
 *
 * Two kinds of slot:
 * - named slots (`STOCK_UI_SLOTS`): the first-layer notice, buttons, links,
 *   notes, the settings dialog's chrome and announcements;
 * - one label per envelope control (`control.<control id>`), expanded here
 *   from the resolved policy, so every control an envelope can carry has its
 *   text in every language, and an act's wording names the exact slot.
 *
 * English is authoritative. Other languages are the SDK's machine
 * translations where they say exactly what the English says
 * (`STOCK_TRANSLATION_ORIGIN`); a slot a language lacks falls back to the
 * English row, tagged `en`, which the SDK marks with `lang`.
 */

import type { Artifact } from './artifact';
import type { Control } from './envelope';
import { nfc } from './internal/message';
import { compareStrings, uniqueSorted } from './internal/order';
import { STOCK_APP_ENGLISH } from './internal/stock-app';
import { STOCK_APP_TRANSLATIONS } from './internal/stock-app-translations';
import {
	purposeDescriptionSlot,
	purposeSlot,
	STOCK_ACTIVITIES,
	STOCK_ENGLISH,
	STOCK_PANEL_ENGLISH,
	STOCK_PATTERNS,
	STOCK_PURPOSES,
} from './internal/stock-english';
import type { StockText } from './internal/stock-english';
import {
	STOCK_TRANSLATION_ORIGIN,
	STOCK_TRANSLATIONS,
} from './internal/stock-translations';
import { effectiveWordingForPlace } from './resolve';
import type {
	Activity,
	Bcp47,
	OperationKey,
	ProjectConfig,
	Purpose,
	ResolvedPolicy,
	Territory,
	Vendor,
} from './types';
import { isSyntheticKey, PURPOSES } from './vocabulary';
import { buildTemplateSet, formatMessage } from './wording';
import type {
	SlotId,
	TemplateRow,
	TemplateSetInput,
	WordingTemplateSet,
} from './wording';

/** A named slot the stock UI renders. */
export type StockUiSlot = keyof typeof STOCK_ENGLISH;

/**
 * Every named slot the SDK's stock UI renders under contract 2, in template
 * order (first layer first). Control labels are `control.<control id>`
 * (`controlLabelSlot`) on top of these.
 */
export const STOCK_UI_SLOTS: readonly StockUiSlot[] = Object.keys(
	STOCK_ENGLISH
) as StockUiSlot[];

/** A slot only the Privacy Choices panel renders (`STOCK_PANEL_SLOTS`). */
export type StockPanelSlot = keyof typeof STOCK_PANEL_ENGLISH;

/**
 * The Privacy Choices panel's slots, the last of `STOCK_UI_SLOTS`: the
 * always-on row, the rights row's options and the vendor table. Some take
 * variables the SDK fills when it renders them (`{count}`, `{category}`,
 * `{vendor}`), so a surface that formats named slots without those (React
 * Native's screen strings) leaves them out.
 */
export const STOCK_PANEL_SLOTS: readonly StockPanelSlot[] = Object.keys(
	STOCK_PANEL_ENGLISH
) as StockPanelSlot[];

/** Every slot with fixed English: the named slots, the panel's last. */
const FIXED_SLOTS: readonly SlotId[] = STOCK_UI_SLOTS;

const fixedEnglish = (slot: SlotId): StockText =>
	(STOCK_ENGLISH as Record<SlotId, StockText>)[slot] ?? { text: '' };

/** Statutory slots: locked, so code and project wording cannot replace them. */
export const STOCK_LOCKED_SLOTS: readonly StockUiSlot[] = STOCK_UI_SLOTS.filter(
	(slot) => (STOCK_ENGLISH[slot] as StockText).locked === true
);

/** Languages the stock wording has text in: English and the SDK's translations. */
export const STOCK_LANGUAGES: readonly Bcp47[] = uniqueSorted([
	'en',
	...Object.keys(STOCK_TRANSLATIONS),
]);

/** How a language's stock text was written: English by hand, the rest by machine. */
export const stockTextOrigin = function stockTextOrigin(
	lang: Bcp47
): 'authored' | typeof STOCK_TRANSLATION_ORIGIN | null {
	if (lang === 'en') {
		return 'authored';
	}
	return Object.hasOwn(STOCK_TRANSLATIONS, lang)
		? STOCK_TRANSLATION_ORIGIN
		: null;
};

// ---------------------------------------------------------------------------
// How the SDK reads a control's text

type ControlRef = Pick<Control, 'id' | 'kind'> &
	Partial<Pick<Control, 'purposes' | 'actor' | 'lockReason'>>;

/**
 * The slot a control's label is in: the notice slots for the notice at
 * collection and the persistent settings link, else `control.<id>`.
 */
export const controlLabelSlot = function controlLabelSlot(
	control: Pick<Control, 'id' | 'kind'>
): SlotId {
	if (control.kind === 'notice-at-collection-link') {
		return 'noticeAtCollection.title';
	}
	return control.id === 'links:settings'
		? 'settingsLink.label'
		: `control.${control.id}`;
};

/** A purpose switch's description slot; other controls have none. */
export const controlDescriptionSlot = function controlDescriptionSlot(
	control: ControlRef
): SlotId | null {
	const [purpose] = control.purposes ?? [];
	return control.kind === 'purpose-switch' && purpose !== undefined
		? purposeDescriptionSlot(purpose)
		: null;
};

/**
 * The note a row shows under its switch: a guardian step in the person's
 * own session, or why a switch is locked (§4.2). `null` when none.
 */
export const controlNoteSlot = function controlNoteSlot(
	control: ControlRef
): StockUiSlot | null {
	if (
		(control.kind === 'consent-step' && control.actor === 'guardian') ||
		control.lockReason === 'needs-guardian'
	) {
		return 'note.needs-guardian';
	}
	switch (control.lockReason) {
		case 'signal-active':
			return 'note.signal-active';
		case 'right-exercised':
			return 'note.right-exercised';
		case 'prohibited':
			return 'note.prohibited';
		default:
			return null;
	}
};

// ---------------------------------------------------------------------------
// The controls a policy's envelopes can carry

const FIXED_CONTROLS: readonly Pick<Control, 'id' | 'kind'>[] = [
	{ id: 'accept-all', kind: 'accept-all' },
	{ id: 'reject-all', kind: 'reject-all' },
	{ id: 'settings-link', kind: 'settings-link' },
	{ id: 'links:settings', kind: 'settings-link' },
	{ id: 'notice-at-collection', kind: 'notice-at-collection-link' },
	{ id: 'acknowledge', kind: 'acknowledge' },
	{ id: 'close', kind: 'close' },
	{ id: 'signal-status', kind: 'signal-status' },
];

export type PolicyWording = Pick<
	ResolvedPolicy,
	'operations' | 'constraints' | 'rights' | 'settings' | 'terms'
>;

/** A per-control label: its control id and how its text is made. */
type ControlText =
	| { id: string; kind: 'purpose'; purpose: Purpose }
	| { id: string; kind: 'operation'; operation: OperationKey }
	| {
			id: string;
			kind: 'separate';
			operation: OperationKey;
			activity: Activity;
			actor: 'person' | 'guardian' | 'self';
	  }
	| {
			id: string;
			kind: 'step';
			operation: OperationKey;
			actor: 'guardian' | 'self';
	  }
	| { id: string; kind: 'right'; titles: Readonly<Record<Bcp47, string>> };

/**
 * Every control id whose label the policy's envelopes can need, beyond the
 * fixed controls: purpose, operation, separate, step and objection switches
 * and right links, as `envelope` names them (§5, NOTES items 28a, 29, 30).
 * It is a superset: a switch a migrated denial adds is listed too.
 */
const controlTexts = function controlTexts(
	policy: PolicyWording
): ControlText[] {
	const out = new Map<string, ControlText>();
	const add = (text: ControlText) => {
		if (!out.has(text.id)) {
			out.set(text.id, text);
		}
	};
	const consent = policy.constraints.filter((c) => c.requirement === 'consent');
	const site = policy.operations.filter((o) => !o.synthetic);
	const purposes = new Set<Purpose>([
		...consent.map((c) => c.purpose),
		...site.flatMap((o) => o.purposes),
	]);
	for (const purpose of PURPOSES.filter((q) => purposes.has(q))) {
		add({ id: `purpose:${purpose}`, kind: 'purpose', purpose });
	}
	for (const op of site) {
		if (isSyntheticKey(op.key)) {
			continue;
		}
		const own = new Set<Purpose>([
			...op.purposes,
			...consent.filter((c) => c.operation === op.key).map((c) => c.purpose),
		]);
		for (const q of PURPOSES.filter((p) => own.has(p))) {
			add({ id: `op:${op.key}@${q}`, kind: 'operation', operation: op.key });
		}
	}
	const synthetic = new Set(
		policy.operations.filter((o) => o.synthetic).map((o) => o.key)
	);
	for (const c of consent) {
		if (c.separate) {
			const base = `sep:${c.operation}#${c.purpose}#${c.activity}`;
			add({
				activity: c.activity,
				actor: c.grantBy,
				id: c.grantBy === 'person' ? base : `${base}@${c.grantBy}`,
				kind: 'separate',
				operation: c.operation,
			});
		} else if (c.grantBy !== 'person' && !synthetic.has(c.operation)) {
			add({
				actor: c.grantBy,
				id: `step:${c.grantBy}:${c.operation}@${c.purpose}`,
				kind: 'step',
				operation: c.operation,
			});
		}
	}
	for (const op of site) {
		if (
			policy.constraints.some(
				(c) => c.operation === op.key && c.requirement === 'can-object'
			)
		) {
			add({ id: `object:${op.key}`, kind: 'operation', operation: op.key });
		}
	}
	const groups = new Map<string, (typeof policy.rights)[number]>();
	for (const right of policy.rights) {
		add({ id: `right:${right.id}`, kind: 'right', titles: right.titles });
		const key = right.alternativeGroup;
		if (key !== undefined && !groups.has(key)) {
			groups.set(key, right);
		}
	}
	for (const [key, first] of groups) {
		add({ id: `right-group:${key}`, kind: 'right', titles: first.titles });
	}
	return [...out.values()].sort((a, b) => compareStrings(a.id, b.id));
};

/**
 * Every label slot the envelopes of `policy` can need, fixed controls
 * included: each is `controlLabelSlot` of a control `envelope` can emit.
 */
export const controlLabelSlots = function controlLabelSlots(
	policy: PolicyWording
): SlotId[] {
	return uniqueSorted([
		...FIXED_CONTROLS.map(controlLabelSlot),
		...controlTexts(policy).map((t) => `control.${t.id}`),
	]);
};

/** Every slot the stock UI needs for `policy`: named slots, purpose descriptions and control labels. */
export const requiredSlots = function requiredSlots(
	policy: PolicyWording
): SlotId[] {
	const texts = controlTexts(policy);
	return uniqueSorted([
		...FIXED_SLOTS,
		...controlLabelSlots(policy),
		...texts.flatMap((t) =>
			t.kind === 'purpose' ? [purposeDescriptionSlot(t.purpose)] : []
		),
	]);
};

// ---------------------------------------------------------------------------
// Building the template set

export interface StockWordingInput {
	policy: PolicyWording;
	/** Default: the policy's `languagesOffer`, `languageDefault` and the project's languages. */
	languages?: readonly Bcp47[];
	/** Default: the policy's `languageDefault`, else `en`. */
	languageDefault?: Bcp47;
	/** The project's vendors, for operation names. */
	vendors?: readonly Vendor[];
	/** Display names of operations, the same in every language. */
	operationNames?: Readonly<Record<OperationKey, string>>;
	/**
	 * `ProjectConfig.wording`: overrides of unlocked slots, and per-language
	 * operation names as `operation.<key>`.
	 */
	project?: ProjectConfig['wording'];
}

/** Text as a template: braces quoted, so a name never reads as a variable. */
const literal = (text: string): string =>
	/[{}]/u.test(text)
		? text.replaceAll("'", "''").replaceAll(/[{}]/gu, (c) => `'${c}'`)
		: text;

const englishOf = (text: StockText): string => text.text;

/** A named slot's text in `lang`, if the stock wording has it there. */
const stockText = (lang: Bcp47, slot: SlotId, en: string): string | undefined =>
	lang === 'en' ? en : STOCK_TRANSLATIONS[lang]?.[slot];

const declared = (
	texts: ProjectConfig['wording'],
	lang: Bcp47,
	slot: SlotId
): string | undefined => {
	const own =
		texts !== undefined && Object.hasOwn(texts, lang) ? texts[lang] : undefined;
	return own !== undefined && Object.hasOwn(own, slot) ? own[slot] : undefined;
};

type Texts = Record<Bcp47, Record<SlotId, string>>;

const put = function put(
	into: Texts,
	lang: Bcp47,
	slot: SlotId,
	text: string
): void {
	into[lang] ??= {};
	into[lang][slot] = text;
};

/** `template` with `values`, when the language has the template and every value. */
const fill = function fill(
	template: string | undefined,
	values: Readonly<Record<string, string | undefined>>
): string | undefined {
	if (template === undefined || Object.values(values).includes(undefined)) {
		return undefined;
	}
	const variables = Object.fromEntries(
		Object.entries(values).map(([name, value]) => [
			name,
			{ kind: 'text' as const, value: value ?? '' },
		])
	);
	return formatMessage(template, variables);
};

const pattern = (lang: Bcp47, which: keyof typeof STOCK_PATTERNS) =>
	lang === 'en' ? STOCK_PATTERNS[which].text : undefined;

/** Per-language purpose titles and operation names for composing labels. */
const namer = function namer(input: StockWordingInput) {
	const { policy, project } = input;
	const vendors = new Map((input.vendors ?? []).map((v) => [v.id, v.name]));
	const servicesOf = new Map<string, Set<string>>();
	for (const op of policy.operations) {
		if (op.vendor !== null && op.service !== null) {
			servicesOf.set(
				op.vendor,
				new Set([...(servicesOf.get(op.vendor) ?? []), op.service])
			);
		}
	}
	const purposeTitle = (lang: Bcp47, q: Purpose): string | undefined =>
		declared(project, lang, purposeSlot(q)) ??
		stockText(lang, purposeSlot(q), STOCK_PURPOSES[q].title.text);
	/** The vendor's name, with the service when the vendor runs several, else the service id. */
	const serviceName = (key: OperationKey): string => {
		const op = policy.operations.find((o) => o.key === key);
		const service = op?.service ?? key;
		const vendorId = op?.vendor ?? null;
		const vendor = vendorId === null ? undefined : vendors.get(vendorId);
		if (vendor === undefined) {
			return service;
		}
		return (servicesOf.get(vendorId ?? '')?.size ?? 0) > 1
			? `${vendor} (${service})`
			: vendor;
	};
	/** An operation's name: project wording, the caller's names, the vendor, its id. */
	const operationName = (
		lang: Bcp47,
		key: OperationKey
	): string | undefined => {
		const own = declared(project, lang, `operation.${key}`);
		if (own !== undefined) {
			return own;
		}
		if (key.startsWith('purpose:')) {
			return purposeTitle(lang, key.slice('purpose:'.length) as Purpose);
		}
		const named = input.operationNames?.[key];
		if (named !== undefined) {
			return named;
		}
		const slash = key.indexOf('/');
		const name = serviceName(key);
		return slash === -1 ? name : `${name} (${key.slice(slash + 1)})`;
	};
	return { operationName, purposeTitle };
};

/** A control's label in `lang`, when every part of it exists there. */
const labelIn = function labelIn(
	names: ReturnType<typeof namer>,
	lang: Bcp47,
	text: ControlText
): string | undefined {
	switch (text.kind) {
		case 'purpose':
			return names.purposeTitle(lang, text.purpose);
		case 'operation':
			return names.operationName(lang, text.operation);
		case 'separate': {
			const row = fill(pattern(lang, 'separate'), {
				activity:
					lang === 'en' ? STOCK_ACTIVITIES[text.activity].text : undefined,
				operation: names.operationName(lang, text.operation),
			});
			return text.actor === 'person'
				? row
				: fill(pattern(lang, text.actor), { label: row });
		}
		case 'step':
			return fill(pattern(lang, text.actor), {
				label: names.operationName(lang, text.operation),
			});
		default:
			return undefined;
	}
};

/** Locked text: the stock statutory slots, then the policy's `terms`, then right titles. */
const lockedTexts = function lockedTexts(
	policy: PolicyWording,
	texts: readonly ControlText[]
): Texts {
	const locked: Texts = {};
	for (const slot of STOCK_LOCKED_SLOTS) {
		put(locked, 'en', slot, englishOf(STOCK_ENGLISH[slot]));
	}
	for (const [lang, terms] of Object.entries(policy.terms ?? {})) {
		for (const [slot, text] of Object.entries(terms)) {
			put(locked, lang, slot, text);
		}
	}
	for (const text of texts) {
		if (text.kind === 'right') {
			for (const [lang, title] of Object.entries(text.titles)) {
				put(locked, lang, `control.${text.id}`, title);
			}
		}
	}
	return locked;
};

/**
 * The template inputs for `buildTemplateSet`: the named slots and one label
 * per control the policy's envelopes can carry, in each language of the
 * set (English always, as the fallback); locked text is the stock
 * statutory slots, then the policy's `terms`, then right titles.
 */
export const stockTemplateInput = function stockTemplateInput(
	input: StockWordingInput
): TemplateSetInput {
	const { policy } = input;
	const languageDefault =
		input.languageDefault ?? policy.settings.languageDefault ?? 'en';
	const languages = uniqueSorted([
		...(input.languages ?? [
			...(policy.settings.languagesOffer ?? []),
			...Object.keys(input.project ?? {}),
		]),
		languageDefault,
	]);
	const texts = controlTexts(policy);
	const names = namer(input);
	const base: Texts = {};
	for (const lang of uniqueSorted([...languages, 'en'])) {
		for (const slot of FIXED_SLOTS) {
			const source = fixedEnglish(slot);
			const text = stockText(lang, slot, englishOf(source));
			if (text !== undefined && source.locked !== true) {
				put(base, lang, slot, text);
			}
		}
		for (const text of texts) {
			const label = labelIn(names, lang, text);
			if (label !== undefined) {
				put(base, lang, `control.${text.id}`, literal(label));
			}
			if (text.kind === 'purpose') {
				const slot = purposeDescriptionSlot(text.purpose);
				const description = stockText(
					lang,
					slot,
					STOCK_PURPOSES[text.purpose].description.text
				);
				if (description !== undefined) {
					put(base, lang, slot, description);
				}
			}
		}
	}
	const locked = lockedTexts(policy, texts);
	const named = new Set<string>(FIXED_SLOTS);
	const slots = [
		...FIXED_SLOTS,
		...uniqueSorted(
			[
				...texts.map((t) => `control.${t.id}`),
				...texts.flatMap((t) =>
					t.kind === 'purpose' ? [purposeDescriptionSlot(t.purpose)] : []
				),
				...Object.values(locked).flatMap((t) => Object.keys(t)),
			].filter((slot) => !named.has(slot))
		),
	];
	return {
		base,
		languageDefault,
		languages,
		locked,
		project: input.project,
		slots,
	};
};

/** `buildTemplateSet(stockTemplateInput(input))`. */
export const stockTemplateSet = function stockTemplateSet(
	input: StockWordingInput
): WordingTemplateSet {
	return buildTemplateSet(stockTemplateInput(input));
};

/** Input for {@link policyTemplateSet}. */
export interface PolicyTemplateSetInput {
	/** Compiled artifact supplying project wording, per-place wording overrides, and vendors. */
	artifact: Artifact;
	/** Resolved policy (from pass 1) or a combined policy whose slots cover a group of places. */
	policy: PolicyWording;
	/** Place the policy was resolved for (`null` for unknown or fallback). */
	place: Territory | null;
	/** Default: the policy's `languagesOffer`, `languageDefault` and the merged project languages. */
	languages?: readonly Bcp47[];
	/** Default: the policy's `languageDefault`, else `en`. */
	languageDefault?: Bcp47;
	/** Overrides `artifact.config.vendors` when provided. */
	vendors?: readonly Vendor[];
	/** Display names of operations, the same in every language. */
	operationNames?: Readonly<Record<OperationKey, string>>;
}

/**
 * Builds the wording template set for a resolved policy from `artifact` and
 * `place`: stock templates, locked policy text, project wording
 * (`artifact.config.wording`), and the most specific per-place override
 * (`artifact.config.wordingOverrides`) for `place`. Locked slots stay locked.
 */
export const policyTemplateSet = function policyTemplateSet(
	input: PolicyTemplateSetInput
): WordingTemplateSet {
	return stockTemplateSet({
		languageDefault: input.languageDefault,
		languages: input.languages,
		operationNames: input.operationNames,
		policy: input.policy,
		project: effectiveWordingForPlace(input.artifact, input.place),
		vendors: input.vendors ?? input.artifact.config.vendors,
	});
};

/**
 * The slots a set lacks in each of its languages, against what the stock UI
 * needs for `policy` (`requiredSlots`). Empty means every control's label
 * and every chrome string resolves in every language.
 */
export const missingSlots = function missingSlots(
	set: WordingTemplateSet,
	policy: PolicyWording
): { language: Bcp47; slot: SlotId }[] {
	const required = requiredSlots(policy);
	return Object.entries(set.languages).flatMap(([language, rows]) => {
		const have = new Set(rows.map((row) => row[0]));
		return required
			.filter((slot) => !have.has(slot))
			.map((slot) => ({ language, slot }));
	});
};

// ---------------------------------------------------------------------------
// App wording

/** A slot apps show in their own words (`appTemplateSet`). */
export type StockAppSlot = keyof typeof STOCK_APP_ENGLISH;

/**
 * The slots whose web wording names a browser, a website or cookies, which
 * apps show in their own words: the first-layer body, the settings intro,
 * the Global Privacy Control note, the opt-out lift confirmation and the
 * purpose descriptions.
 */
export const STOCK_APP_SLOTS: readonly StockAppSlot[] = Object.keys(
	STOCK_APP_ENGLISH
) as StockAppSlot[];

/** A slot's app text in `lang`, if the app wording has it there. */
const appText = (lang: Bcp47, slot: StockAppSlot): string | undefined =>
	lang === 'en'
		? STOCK_APP_ENGLISH[slot].text
		: STOCK_APP_TRANSLATIONS[lang]?.[slot];

const isAppSlot = (slot: SlotId): slot is StockAppSlot =>
	Object.hasOwn(STOCK_APP_ENGLISH, slot);

/**
 * The template set an iOS or Android app shows: `set` with each stock row
 * of a `STOCK_APP_SLOTS` slot in the app's words, in the row's own
 * language. A row a project wrote, a locked row and every other slot stay
 * as they are, so web's set is unchanged and the app's differs from it
 * only where web says "browser", "website" or "cookies". A language the
 * app wording lacks gets its English, tagged `en`.
 */
export const appTemplateSet = function appTemplateSet(
	set: WordingTemplateSet
): WordingTemplateSet {
	const appRow = (row: TemplateRow): TemplateRow => {
		const [slot, , locked, lang, source] = row;
		if (source !== 'template' || locked || !isAppSlot(slot)) {
			return row;
		}
		const own = appText(lang, slot);
		return own === undefined
			? [slot, nfc(STOCK_APP_ENGLISH[slot].text), false, 'en', source]
			: [slot, nfc(own), false, lang, source];
	};
	return {
		languages: Object.fromEntries(
			Object.entries(set.languages).map(([lang, rows]) => [
				lang,
				rows.map(appRow),
			])
		),
	};
};
