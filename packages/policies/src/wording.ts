/**
 * Wording (spec D14, §10.4, §10.10; impl/sdk.md §5). Templates are compiled
 * on the server into a template set covering every language; both sides
 * format them with the same code. A rendered act's text is an ordered list
 * of `(slot or control, lang, text, source)` rows with a `wording` hash.
 *
 * The formatter reads an ICU MessageFormat subset: plain text, `{var}`,
 * `{n, plural, …}` with `#` and `=n` cases, and `{x, select, …}`. The plural
 * category comes from the caller; nothing here reads `Intl` or the locale.
 */

import { canonicalSet, digest } from './digest';
import {
	formatMessage,
	nfc,
	parseMessage,
	WordingError,
} from './internal/message';
import type { MessageNode, WordingVariables } from './internal/message';
import { compareStrings, uniqueSorted } from './internal/order';
import type { Bcp47, Hash, Id, OperationKey } from './types';

export { formatMessage, parseMessage, WordingError } from './internal/message';
export type {
	MessageNode,
	PluralCategory,
	WordingErrorCode,
	WordingVariables,
} from './internal/message';

export type SlotId = string;

/** Where a row's text came from. */
export type WordingSource = 'template' | 'pack' | 'project' | 'code';

/** One slot of one language: `[slot, text, locked, lang, source]`. */
export type TemplateRow = readonly [
	slot: SlotId,
	text: string,
	locked: boolean,
	lang: Bcp47,
	source: Exclude<WordingSource, 'code'>,
];

/** Every language's slots, each list in semantic order. */
export interface WordingTemplateSet {
	languages: Readonly<Record<Bcp47, readonly TemplateRow[]>>;
}

/** A non-locked override from code (§5.3); `text: null` for an unbound non-string label. */
export interface CodeLabel {
	slot: SlotId;
	text: string | null;
	source: 'code';
	nfc?: false;
}

/** One rendered row: `[slot or control, lang, text, source]` (D14). */
export type WordingRow = readonly [
	slot: SlotId,
	lang: Bcp47,
	text: string | null,
	source: WordingSource,
];

export interface WordingList {
	templateSet: Hash;
	language: Bcp47;
	rows: readonly WordingRow[];
	/** False when a code label has no text (an unbound non-string label). */
	verifiable: boolean;
}

/** Variable names a template reads, sorted. */
export const placeholders = function placeholders(text: string): string[] {
	const names = new Set<string>();
	const walk = (nodes: readonly MessageNode[]) => {
		for (const node of nodes) {
			if (node.type === 'var') {
				names.add(node.name);
			} else if (node.type === 'plural' || node.type === 'select') {
				names.add(node.name);
				Object.values(node.options).forEach(walk);
			}
		}
	};
	walk(parseMessage(text));
	return [...names].sort(compareStrings);
};

// ---------------------------------------------------------------------------
// Template sets

/** `template-set:` over every language's rows, order preserved. */
export const templateSetHash = function templateSetHash(
	set: WordingTemplateSet
): Hash {
	return digest('template-set', set.languages);
};

export interface TemplateSetInput {
	/** Every language the set covers (`languagesOffer ∪ {languageDefault}` ∪ project languages). */
	languages: readonly Bcp47[];
	languageDefault: Bcp47;
	/** Slot order: first-layer slots first, then settings slots. */
	slots: readonly SlotId[];
	/** Inth base templates per language. */
	base: Readonly<Record<Bcp47, Readonly<Record<SlotId, string>>>>;
	/** Locked legal text per language (pack `terms`, right titles). */
	locked?: Readonly<Record<Bcp47, Readonly<Record<SlotId, string>>>>;
	/** `ProjectConfig.wording`: overrides of unlocked slots only. */
	project?: Readonly<Record<Bcp47, Readonly<Record<SlotId, string>>>>;
}

/** A declared template; inherited `Object.prototype` names are never slots. */
const declared = function declared(
	texts: Readonly<Record<Bcp47, Readonly<Record<SlotId, string>>>> | undefined,
	lang: Bcp47,
	slot: SlotId
): string | undefined {
	const slots =
		texts !== undefined && Object.hasOwn(texts, lang) ? texts[lang] : undefined;
	return slots !== undefined && Object.hasOwn(slots, slot)
		? slots[slot]
		: undefined;
};

/**
 * Builds a template set (api.md §3.5): per language, base templates, then
 * locked pack text, then project overrides of unlocked slots. A slot a
 * language lacks falls back to `languageDefault`, then `en`, tagged with
 * the language it came from. A slot no language has is left out.
 */
export const buildTemplateSet = function buildTemplateSet(
	input: TemplateSetInput
): WordingTemplateSet {
	const lockedLanguages = uniqueSorted(Object.keys(input.locked ?? {}));
	/**
	 * A locked slot keeps its legal text in every language: its own, else
	 * languageDefault, en, then any language that locks it (D14).
	 */
	const lockedRow = (lang: Bcp47, slot: SlotId): TemplateRow | null => {
		for (const from of [
			lang,
			input.languageDefault,
			'en',
			...lockedLanguages,
		]) {
			const text = declared(input.locked, from, slot);
			if (text !== undefined) {
				return [slot, nfc(text), true, from, 'pack'];
			}
		}
		return null;
	};
	const own = (lang: Bcp47, slot: SlotId): TemplateRow | null => {
		const project = declared(input.project, lang, slot);
		if (project !== undefined) {
			return [slot, nfc(project), false, lang, 'project'];
		}
		const base = declared(input.base, lang, slot);
		return base === undefined
			? null
			: [slot, nfc(base), false, lang, 'template'];
	};
	const languages: Record<Bcp47, TemplateRow[]> = {};
	for (const lang of uniqueSorted([
		...input.languages,
		input.languageDefault,
	])) {
		const rows: TemplateRow[] = [];
		for (const slot of input.slots) {
			const row =
				lockedRow(lang, slot) ??
				own(lang, slot) ??
				own(input.languageDefault, slot) ??
				own('en', slot);
			if (row !== null) {
				parseMessage(row[1]);
				rows.push(row);
			}
		}
		languages[lang] = rows;
	}
	return { languages };
};

export interface FormatInput {
	templateSetHash?: Hash;
	language: Bcp47;
	variables: WordingVariables;
	/** The slots shown for the control, in display order. */
	slots: readonly SlotId[];
	codeLabels: readonly CodeLabel[];
}

/**
 * Renders the slots of one control in one language (D14). A code label
 * replaces its slot's text (source `code`); a code label naming a control
 * rather than a slot is appended after the slots. Overriding a locked slot
 * throws `locked-slot`.
 */
export const formatWording = function formatWording(
	set: WordingTemplateSet,
	input: FormatInput
): WordingList {
	const rows = set.languages[input.language];
	if (rows === undefined) {
		throw new WordingError(
			'unknown-language',
			`No templates for '${input.language}'`
		);
	}
	const bySlot = new Map(rows.map((row) => [row[0], row]));
	const labels = new Map(input.codeLabels.map((label) => [label.slot, label]));
	const out: WordingRow[] = [];
	let verifiable = true;
	for (const slot of input.slots) {
		const row = bySlot.get(slot);
		if (row === undefined) {
			throw new WordingError('unknown-slot', `No slot '${slot}'`);
		}
		const [, text, locked, lang, source] = row;
		const label = labels.get(slot);
		if (label !== undefined) {
			if (locked) {
				throw new WordingError('locked-slot', `Slot '${slot}' is locked`);
			}
			labels.delete(slot);
			verifiable &&= label.text !== null;
			out.push([
				slot,
				input.language,
				label.text === null ? null : nfc(label.text),
				'code',
			]);
			continue;
		}
		out.push([slot, lang, formatMessage(text, input.variables), source]);
	}
	for (const label of input.codeLabels) {
		// The last label for a control wins, as it does for a slot.
		if (labels.get(label.slot) !== label) {
			continue;
		}
		if (bySlot.get(label.slot)?.[2] === true) {
			throw new WordingError('locked-slot', `Slot '${label.slot}' is locked`);
		}
		verifiable &&= label.text !== null;
		out.push([
			label.slot,
			input.language,
			label.text === null ? null : nfc(label.text),
			'code',
		]);
	}
	return {
		language: input.language,
		rows: out,
		templateSet: input.templateSetHash ?? templateSetHash(set),
		verifiable,
	};
};

/** `wording:` over the template set, language and ordered rows. */
export const wordingHash = function wordingHash(list: WordingList): Hash {
	return digest('wording', {
		language: list.language,
		rows: list.rows,
		templateSet: list.templateSet,
	});
};

// ---------------------------------------------------------------------------
// Notice versions (§10.4)

/**
 * Which notice a version is of. Its id is a qualified row id (§10.12),
 * except the settings-link notice's reserved id (§10.4).
 */
export type NoticeKind =
	| 'first-layer'
	| 'notice-at-collection'
	| 'settings-link';

export { SETTINGS_LINK_NOTICE } from './vocabulary';

/** The template slots that make up each notice: its kind's slot prefix. */
export const NOTICE_SLOT_PREFIX: Readonly<Record<NoticeKind, string>> = {
	'first-layer': 'firstLayer.',
	'notice-at-collection': 'noticeAtCollection.',
	'settings-link': 'settingsLink.',
};

/**
 * `notice:` over the notice's slots in every language of the template set
 * plus the operations it discloses, per scope. Changing the language never
 * changes it; changing the notice's wording in any language does.
 */
export const noticeVersion = function noticeVersion(
	set: WordingTemplateSet | null,
	notice: NoticeKind,
	operations: readonly OperationKey[],
	scope: 'device' | 'known-person'
): Hash {
	const prefix = NOTICE_SLOT_PREFIX[notice];
	const slots: Record<Bcp47, TemplateRow[]> = {};
	for (const [lang, rows] of Object.entries(set?.languages ?? {})) {
		slots[lang] = rows.filter((row) => row[0].startsWith(prefix));
	}
	return digest('notice', {
		notice,
		operations: canonicalSet(operations),
		scope,
		slots,
	});
};

/** Every slot id in the set's languages, for checks. */
export const slotIds = function slotIds(set: WordingTemplateSet): Id[] {
	return uniqueSorted(
		Object.values(set.languages).flatMap((rows) => rows.map((row) => row[0]))
	);
};
