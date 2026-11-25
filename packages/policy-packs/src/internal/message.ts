/**
 * The ICU MessageFormat subset both sides format wording with: plain text,
 * `{var}`, `{n, plural, …}` with `#` and `=n` cases, and `{x, select, …}`.
 * The plural category comes from the caller; nothing here reads `Intl` or
 * the locale. Kept apart from `wording` so the session can format slots
 * without loading template sets or hashing.
 */

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/** Canonical wire shape (impl/sdk.md §5.1, api.md §4.1). */
export type WordingVariables = Readonly<
	Record<
		string,
		| { kind: 'text'; value: string }
		| { kind: 'count'; value: number; plural: PluralCategory }
		| { kind: 'date'; value: string; formatted: string }
	>
>;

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

/** ICU's explicit-value syntax; `Number()` would also take `0x1` or `1_0`. */
const EXACT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;

/** An exact plural case (`=1.0`) keyed by its numeric value, as render looks it up. */
const exactKey = function exactKey(
	cursor: Cursor,
	key: string,
	type: string
): string {
	if (type !== 'plural' || !key.startsWith('=')) {
		return key;
	}
	const literal = key.slice(1);
	const value = Number(literal);
	if (!EXACT.test(literal) || !Number.isFinite(value)) {
		return fail(cursor, `Malformed plural selector '${key}'`);
	}
	return `=${value}`;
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
			const key = exactKey(cursor, readWord(cursor), type);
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

// ---------------------------------------------------------------------------
// Formatter

/** A supplied variable; inherited `Object.prototype` names are never supplied. */
const variable = (variables: WordingVariables, name: string) => {
	const value = Object.hasOwn(variables, name) ? variables[name] : undefined;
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

export const nfc = (text: string): string =>
	typeof text.normalize === 'function' ? text.normalize('NFC') : text;

/** Formats one template with variables (plural categories from the caller). */
export const formatMessage = function formatMessage(
	text: string,
	variables: WordingVariables
): string {
	return nfc(render(parseMessage(text), variables, null));
};
