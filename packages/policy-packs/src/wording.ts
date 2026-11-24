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
import { compareStrings, uniqueSorted } from './internal/order';
import type { Bcp47, Hash, Id, OperationKey } from './types';

export type SlotId = string;
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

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

/** Canonical wire shape (impl/sdk.md §5.1, api.md §4.1). */
export type WordingVariables = Readonly<
	Record<
		string,
		| { kind: 'text'; value: string }
		| { kind: 'count'; value: number; plural: PluralCategory }
		| { kind: 'date'; value: string; formatted: string }
	>
>;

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

export type WordingErrorCode =
	| 'invalid-template'
	| 'missing-variable'
	| 'unknown-language'
	| 'unknown-slot'
	| 'locked-slot';

export class WordingError extends Error {
	readonly code: WordingErrorCode;

	constructor(code: WordingErrorCode, message: string) {
		super(message);
		this.name = 'WordingError';
		this.code = code;
	}
}

// ---------------------------------------------------------------------------
// Parser

export type MessageNode =
	| { type: 'text'; value: string }
	| { type: 'var'; name: string }
	| { type: 'pound' }
	| {
			type: 'plural' | 'select';
			name: string;
			options: Readonly<Record<string, readonly MessageNode[]>>;
	  };

interface Cursor {
	text: string;
	at: number;
}

const fail = (cursor: Cursor, why: string): never => {
	throw new WordingError(
		'invalid-template',
		`${why} at ${cursor.at} in ${JSON.stringify(cursor.text)}`
	);
};

const skipSpace = (cursor: Cursor): void => {
	while (/\s/u.test(cursor.text[cursor.at] ?? '')) {
		cursor.at += 1;
	}
};

const readWord = (cursor: Cursor): string => {
	skipSpace(cursor);
	const match = /^[^\s,{}]+/u.exec(cursor.text.slice(cursor.at));
	if (match === null) {
		return fail(cursor, 'Expected a name');
	}
	cursor.at += match[0].length;
	skipSpace(cursor);
	return match[0];
};

const consume = (cursor: Cursor, char: string): void => {
	if (cursor.text[cursor.at] !== char) {
		fail(cursor, `Expected '${char}'`);
	}
	cursor.at += 1;
};

/**
 * ICU quoting: `''` is one apostrophe; an apostrophe before `{`, `}` or
 * (inside a plural) `#` starts literal text up to the next lone apostrophe.
 */
const readQuoted = (cursor: Cursor, inPlural: boolean): string | null => {
	const { text } = cursor;
	const next = text[cursor.at + 1];
	if (next === "'") {
		cursor.at += 2;
		return "'";
	}
	if (next === '{' || next === '}' || (inPlural && next === '#')) {
		let out = '';
		cursor.at += 1;
		while (cursor.at < text.length) {
			const char = text[cursor.at];
			if (char === "'") {
				if (text[cursor.at + 1] === "'") {
					out += "'";
					cursor.at += 2;
					continue;
				}
				cursor.at += 1;
				return out;
			}
			out += char;
			cursor.at += 1;
		}
		return out;
	}
	return null;
};

/** An exact plural case (`=1.0`) keyed by its numeric value, as render looks it up. */
const exactKey = function exactKey(key: string, type: string): string {
	if (type !== 'plural' || !key.startsWith('=')) {
		return key;
	}
	const value = Number(key.slice(1));
	return key.length > 1 && Number.isFinite(value) ? `=${value}` : key;
};

const parseNodes = function parseNodes(
	cursor: Cursor,
	inPlural: boolean,
	nested: boolean
): MessageNode[] {
	const nodes: MessageNode[] = [];
	let text = '';
	const flush = () => {
		if (text !== '') {
			nodes.push({ type: 'text', value: text });
			text = '';
		}
	};
	const argument = (): MessageNode => {
		const name = readWord(cursor);
		if (cursor.text[cursor.at] === '}') {
			cursor.at += 1;
			return { name, type: 'var' };
		}
		consume(cursor, ',');
		const type = readWord(cursor);
		if (type !== 'plural' && type !== 'select') {
			return fail(cursor, `Unsupported argument type '${type}'`);
		}
		consume(cursor, ',');
		const options = Object.create(null) as Record<string, MessageNode[]>;
		skipSpace(cursor);
		while (cursor.text[cursor.at] !== '}') {
			if (cursor.at >= cursor.text.length) {
				fail(cursor, "Expected '}'");
			}
			const key = exactKey(readWord(cursor), type);
			consume(cursor, '{');
			options[key] = parseNodes(cursor, type === 'plural', true);
			consume(cursor, '}');
			skipSpace(cursor);
		}
		cursor.at += 1;
		if (options.other === undefined) {
			fail(cursor, `'${name}' has no 'other' case`);
		}
		return { name, options, type };
	};
	while (cursor.at < cursor.text.length) {
		const char = cursor.text[cursor.at];
		if (char === "'") {
			const quoted = readQuoted(cursor, inPlural);
			if (quoted === null) {
				text += char;
				cursor.at += 1;
			} else {
				text += quoted;
			}
			continue;
		}
		if (char === '}') {
			if (!nested) {
				fail(cursor, "Unexpected '}'");
			}
			break;
		}
		if (char === '#' && inPlural) {
			flush();
			nodes.push({ type: 'pound' });
			cursor.at += 1;
			continue;
		}
		if (char === '{') {
			flush();
			cursor.at += 1;
			nodes.push(argument());
			continue;
		}
		text += char;
		cursor.at += 1;
	}
	flush();
	return nodes;
};

/** Parses a template in the ICU subset; throws `invalid-template`. */
export const parseMessage = function parseMessage(text: string): MessageNode[] {
	return parseNodes({ at: 0, text }, false, false);
};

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
// Formatter

const variable = (variables: WordingVariables, name: string) => {
	const value = variables[name];
	if (value === undefined) {
		throw new WordingError('missing-variable', `No variable '${name}'`);
	}
	return value;
};

/** A declared case; inherited `Object.prototype` names are never cases. */
const option = (
	options: Readonly<Record<string, readonly MessageNode[]>>,
	key: string
): readonly MessageNode[] | undefined =>
	Object.hasOwn(options, key) ? options[key] : undefined;

const render = function render(
	nodes: readonly MessageNode[],
	variables: WordingVariables,
	count: number | null
): string {
	let out = '';
	for (const node of nodes) {
		switch (node.type) {
			case 'text':
				out += node.value;
				break;
			case 'pound':
				out += count === null ? '#' : String(count);
				break;
			case 'var': {
				const value = variable(variables, node.name);
				out += value.kind === 'date' ? value.formatted : String(value.value);
				break;
			}
			case 'plural': {
				const value = variable(variables, node.name);
				if (value.kind !== 'count') {
					throw new WordingError(
						'missing-variable',
						`'${node.name}' needs a count`
					);
				}
				const branch =
					option(node.options, `=${value.value}`) ??
					option(node.options, value.plural) ??
					option(node.options, 'other') ??
					[];
				out += render(branch, variables, value.value);
				break;
			}
			default: {
				const value = variable(variables, node.name);
				const key =
					value.kind === 'date' ? value.formatted : String(value.value);
				out += render(
					option(node.options, key) ?? option(node.options, 'other') ?? [],
					variables,
					count
				);
			}
		}
	}
	return out;
};

const nfc = (text: string): string =>
	typeof text.normalize === 'function' ? text.normalize('NFC') : text;

/** Formats one template with variables (plural categories from the caller). */
export const formatMessage = function formatMessage(
	text: string,
	variables: WordingVariables
): string {
	return nfc(render(parseMessage(text), variables, null));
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
			const text = input.locked?.[from]?.[slot];
			if (text !== undefined) {
				return [slot, nfc(text), true, from, 'pack'];
			}
		}
		return null;
	};
	const own = (lang: Bcp47, slot: SlotId): TemplateRow | null => {
		const project = input.project?.[lang]?.[slot];
		if (project !== undefined) {
			return [slot, nfc(project), false, lang, 'project'];
		}
		const base = input.base[lang]?.[slot];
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
		if (!labels.has(label.slot)) {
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
