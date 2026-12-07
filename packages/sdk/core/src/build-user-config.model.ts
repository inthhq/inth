/**
 * Node-only reader for the backend `projectUrl` declared in an app's shared
 * `inth.config.{ts,mts,js,mjs}` file, used by Vite manifest build plugins.
 *
 * Reads static string literals and simple `import.meta.env.*` / `process.env.*`
 * expressions synchronously without executing the module, and evaluates dynamic
 * configs (spreads, variables, computed expressions, template strings using
 * `import.meta.env`) through an isolated Vite SSR loader with the app's aliases
 * and framework-file stubs.
 *
 * @packageDocumentation
 * @internal
 */
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const IDENT_START = /[A-Za-z_$]/u;
const IDENT_PART = /[A-Za-z0-9_$]/u;

const REGEX_PRECEDING_KEYWORDS = new Set([
	'case',
	'delete',
	'do',
	'else',
	'in',
	'instanceof',
	'new',
	'of',
	'return',
	'throw',
	'typeof',
	'void',
	'yield',
]);

const REGEX_PRECEDING_CHARS = new Set([
	'(',
	'[',
	'{',
	',',
	';',
	':',
	'=',
	'!',
	'?',
	'&',
	'|',
	'^',
	'~',
	'+',
	'-',
	'*',
	'%',
	'<',
	'>',
]);

const SIMPLE_ESCAPES: Record<string, string> = {
	n: '\n',
	r: '\r',
	t: '\t',
};

const DEFAULT_ENV_PREFIXES = ['VITE_'] as const;

const normalizeEnvPrefixes = (
	envPrefix: string | readonly string[] | undefined
): string[] => {
	if (envPrefix === undefined) {
		return [...DEFAULT_ENV_PREFIXES];
	}
	return typeof envPrefix === 'string' ? [envPrefix] : [...envPrefix];
};

/** Context for reading `projectUrl` from an app's `inth.config.*`. */
export interface UserConfigProjectUrlOptions {
	/** Resolved Vite `config.resolve.alias` table, forwarded when evaluating dynamic configs. */
	alias?: unknown;
	/** Resolved Vite `config.env` map, if available. */
	env?: Record<string, unknown>;
	/** Directory containing `.env` files, or `false` to disable `.env` loading. Defaults to `root`. */
	envDir?: string | false;
	/** Configured Vite `envPrefix` (defaults to `['VITE_']`). */
	envPrefix?: string | readonly string[];
	/** Active Vite mode (for example `'production'` or `'development'`). */
	mode?: string;
	/** Env lookup matching Vite's `import.meta.env` resolution. */
	readEnv?: (name: string) => string | undefined;
	/** Project root directory. */
	root?: string;
}

/** Result of synchronously inspecting `inth.config.*` for `projectUrl`. */
export type StaticUserConfigProjectUrlResult =
	| { kind: 'absent' }
	| { kind: 'dynamic' }
	| { kind: 'value'; value: string };

/** Result of loading `projectUrl` from `inth.config.*`, distinguishing failures from absence. */
export type UserConfigProjectUrlLoadResult =
	| { kind: 'absent' }
	| { kind: 'error'; reason: string }
	| { kind: 'value'; value: string };

const readIdentifierEnd = (source: string, start: number): number => {
	let i = start;
	while (i < source.length && IDENT_PART.test(source[i] ?? '')) {
		i += 1;
	}
	return i;
};

const skipTrivia = (source: string, start: number): number => {
	let i = start;
	const len = source.length;
	while (i < len) {
		const ch = source[i];
		if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
			i += 1;
		} else if (ch === '/' && source[i + 1] === '/') {
			const nl = source.indexOf('\n', i + 2);
			i = nl === -1 ? len : nl + 1;
		} else if (ch === '/' && source[i + 1] === '*') {
			const end = source.indexOf('*/', i + 2);
			i = end === -1 ? len : end + 2;
		} else {
			break;
		}
	}
	return i;
};

const skipRegexLiteral = (source: string, start: number): number => {
	let i = start + 1;
	let inClass = false;
	const len = source.length;
	while (i < len) {
		const ch = source[i];
		if (ch === '\\') {
			i += 2;
			continue;
		}
		if (ch === '[') {
			inClass = true;
		} else if (ch === ']') {
			inClass = false;
		} else if (ch === '/' && !inClass) {
			i += 1;
			while (i < len && /[a-z]/iu.test(source[i] ?? '')) {
				i += 1;
			}
			return i;
		} else if (ch === '\n') {
			return i;
		}
		i += 1;
	}
	return len;
};

const decodeUnicodeEscape = (
	source: string,
	pos: number
): { char: string; next: number } | undefined => {
	if (source[pos + 1] === '{') {
		const endBrace = source.indexOf('}', pos + 2);
		const hex = endBrace === -1 ? '' : source.slice(pos + 2, endBrace);
		return /^[0-9a-fA-F]+$/u.test(hex)
			? {
					char: String.fromCodePoint(Number.parseInt(hex, 16)),
					next: endBrace + 1,
				}
			: undefined;
	}
	const hex = source.slice(pos + 1, pos + 5);
	return /^[0-9a-fA-F]{4}$/u.test(hex)
		? { char: String.fromCharCode(Number.parseInt(hex, 16)), next: pos + 5 }
		: undefined;
};

const decodeEscape = (
	source: string,
	pos: number
): { char: string; next: number } => {
	const ch = source[pos] ?? '';
	if (ch === '\r') {
		return { char: '', next: source[pos + 1] === '\n' ? pos + 2 : pos + 1 };
	}
	if (ch === '\n') {
		return { char: '', next: pos + 1 };
	}
	const simple = SIMPLE_ESCAPES[ch];
	if (simple !== undefined) {
		return { char: simple, next: pos + 1 };
	}
	if (ch === '0' && !/[0-9]/u.test(source[pos + 1] ?? '')) {
		return { char: '\0', next: pos + 1 };
	}
	if (ch === 'x') {
		const hex = source.slice(pos + 1, pos + 3);
		if (/^[0-9a-fA-F]{2}$/u.test(hex)) {
			return {
				char: String.fromCharCode(Number.parseInt(hex, 16)),
				next: pos + 3,
			};
		}
	}
	if (ch === 'u') {
		const unicode = decodeUnicodeEscape(source, pos);
		if (unicode !== undefined) {
			return unicode;
		}
	}
	return { char: ch, next: pos + 1 };
};

interface ScanState {
	canRegex: boolean;
	depth: number;
}

const isOpenBracket = (ch: string): boolean =>
	ch === '{' || ch === '(' || ch === '[';

const isCloseBracket = (ch: string): boolean =>
	ch === '}' || ch === ')' || ch === ']';

const skipTemplateExpression = (
	source: string,
	start: number,
	skipString: (src: string, pos: number) => number
): number => {
	let i = start;
	let depth = 1;
	let canRegex = true;
	const len = source.length;
	while (i < len && depth > 0) {
		i = skipTrivia(source, i);
		const ch = source[i] ?? '';
		if (ch === "'" || ch === '"' || ch === '`') {
			i = skipString(source, i);
			canRegex = false;
		} else if (ch === '/' && canRegex) {
			i = skipRegexLiteral(source, i);
			canRegex = false;
		} else if (ch === '{') {
			depth += 1;
			canRegex = true;
			i += 1;
		} else if (ch === '}') {
			depth -= 1;
			canRegex = false;
			i += 1;
		} else {
			canRegex = REGEX_PRECEDING_CHARS.has(ch);
			i += 1;
		}
	}
	return i;
};

const readStringLiteral = (
	source: string,
	start: number
): { end: number; value: string | undefined } => {
	const quote = source[start];
	let i = start + 1;
	let out = '';
	let interpolated = false;
	const len = source.length;
	while (i < len) {
		const ch = source[i];
		if (ch === '\\') {
			const decoded = decodeEscape(source, i + 1);
			out += decoded.char;
			i = decoded.next;
			continue;
		}
		if (quote === '`' && ch === '$' && source[i + 1] === '{') {
			interpolated = true;
			i = skipTemplateExpression(
				source,
				i + 2,
				(src, pos) => readStringLiteral(src, pos).end
			);
			continue;
		}
		if (ch === quote) {
			return { end: i + 1, value: interpolated ? undefined : out };
		}
		out += ch;
		i += 1;
	}
	return { end: len, value: undefined };
};

const stepToken = (
	source: string,
	index: number,
	state: ScanState
): { next: number; word?: string } => {
	const ch = source[index] ?? '';
	if (ch === "'" || ch === '"' || ch === '`') {
		state.canRegex = false;
		return { next: readStringLiteral(source, index).end };
	}
	if (ch === '/' && state.canRegex) {
		state.canRegex = false;
		return { next: skipRegexLiteral(source, index) };
	}
	if (isOpenBracket(ch)) {
		state.depth += 1;
		state.canRegex = true;
		return { next: index + 1 };
	}
	if (isCloseBracket(ch)) {
		state.depth = Math.max(0, state.depth - 1);
		state.canRegex = false;
		return { next: index + 1 };
	}
	if (IDENT_START.test(ch)) {
		const end = readIdentifierEnd(source, index);
		const word = source.slice(index, end);
		state.canRegex = REGEX_PRECEDING_KEYWORDS.has(word);
		return { next: end, word };
	}
	state.canRegex = REGEX_PRECEDING_CHARS.has(ch);
	return { next: index + 1 };
};

const skipAngleBrackets = (source: string, start: number): number => {
	let i = start;
	let depth = 0;
	while (i < source.length) {
		i = skipTrivia(source, i);
		const ch = source[i] ?? '';
		if (ch === '<') {
			depth += 1;
			i += 1;
		} else if (ch === '>') {
			depth -= 1;
			i += 1;
			if (depth <= 0) {
				return i;
			}
		} else {
			i += 1;
		}
	}
	return source.length;
};

/**
 * Locates the `{` of a directly exported config object literal or a
 * `defineConsentConfig({ ... })` call (the only wrapper whose return value is
 * guaranteed to preserve `projectUrl` unchanged). Any other call or variable
 * reference returns `undefined` so dynamic evaluation handles it.
 */
const locateDirectConfigObject = (
	source: string,
	start: number
): number | undefined => {
	let i = skipTrivia(source, start);
	while (source[i] === '(') {
		i = skipTrivia(source, i + 1);
	}
	if (source[i] === '{') {
		return i;
	}
	if (!IDENT_START.test(source[i] ?? '')) {
		return undefined;
	}
	let lastIdent = source.slice(i, readIdentifierEnd(source, i));
	let cursor = skipTrivia(source, readIdentifierEnd(source, i));
	while (source[cursor] === '.') {
		cursor = skipTrivia(source, cursor + 1);
		if (!IDENT_START.test(source[cursor] ?? '')) {
			return undefined;
		}
		const end = readIdentifierEnd(source, cursor);
		lastIdent = source.slice(cursor, end);
		cursor = skipTrivia(source, end);
	}
	if (lastIdent !== 'defineConsentConfig') {
		return undefined;
	}
	if (source[cursor] === '<') {
		cursor = skipTrivia(source, skipAngleBrackets(source, cursor));
	}
	if (source[cursor] !== '(') {
		return undefined;
	}
	const argStart = skipTrivia(source, cursor + 1);
	return source[argStart] === '{' ? argStart : undefined;
};

const findDefaultExportObjectStart = (source: string): number | undefined => {
	const state: ScanState = { canRegex: true, depth: 0 };
	let i = 0;
	while (i < source.length) {
		i = skipTrivia(source, i);
		if (i >= source.length) {
			break;
		}
		const { next, word } = stepToken(source, i, state);
		if (state.depth === 0 && word === 'export') {
			const defaultStart = skipTrivia(source, next);
			const defaultEnd = readIdentifierEnd(source, defaultStart);
			if (source.slice(defaultStart, defaultEnd) === 'default') {
				return locateDirectConfigObject(source, defaultEnd);
			}
		}
		i = next;
	}
	return undefined;
};

const isSimpleValueTerminator = (source: string, index: number): boolean => {
	const next = skipTrivia(source, index);
	const ch = source[next];
	if (ch === ',' || ch === '}') {
		return true;
	}
	if (IDENT_START.test(ch ?? '')) {
		const word = source.slice(next, readIdentifierEnd(source, next));
		return word === 'as' || word === 'satisfies';
	}
	return false;
};

const readPropertyKey = (
	source: string,
	start: number
): { end: number; key: string | undefined } => {
	const ch = source[start] ?? '';
	if (IDENT_START.test(ch)) {
		const end = readIdentifierEnd(source, start);
		return { end, key: source.slice(start, end) };
	}
	if (ch === "'" || ch === '"') {
		const parsed = readStringLiteral(source, start);
		return { end: parsed.end, key: parsed.value };
	}
	return { end: start, key: undefined };
};

const matchDotChain = (
	source: string,
	start: number,
	segments: readonly string[]
): number | undefined => {
	let cursor = start;
	for (let idx = 0; idx < segments.length; idx += 1) {
		if (idx > 0) {
			if (source[cursor] !== '.') {
				return undefined;
			}
			cursor = skipTrivia(source, cursor + 1);
		}
		if (!IDENT_START.test(source[cursor] ?? '')) {
			return undefined;
		}
		const end = readIdentifierEnd(source, cursor);
		if (source.slice(cursor, end) !== segments[idx]) {
			return undefined;
		}
		cursor = skipTrivia(source, end);
	}
	return cursor;
};

const readEnvAccessExpression = (
	source: string,
	start: number
):
	| { end: number; envName: string; kind: 'import-meta' | 'process' }
	| undefined => {
	const importMetaEnd = matchDotChain(source, start, ['import', 'meta', 'env']);
	const processEnd =
		importMetaEnd === undefined
			? matchDotChain(source, start, ['process', 'env'])
			: undefined;
	const afterBase = importMetaEnd ?? processEnd;
	const kind = importMetaEnd === undefined ? 'process' : 'import-meta';
	if (afterBase === undefined) {
		return undefined;
	}
	if (source[afterBase] === '.') {
		const nameStart = skipTrivia(source, afterBase + 1);
		if (!IDENT_START.test(source[nameStart] ?? '')) {
			return undefined;
		}
		const nameEnd = readIdentifierEnd(source, nameStart);
		return { end: nameEnd, envName: source.slice(nameStart, nameEnd), kind };
	}
	if (source[afterBase] === '[') {
		const keyStart = skipTrivia(source, afterBase + 1);
		const ch = source[keyStart];
		if (ch !== "'" && ch !== '"') {
			return undefined;
		}
		const parsed = readStringLiteral(source, keyStart);
		const close = skipTrivia(source, parsed.end);
		if (parsed.value !== undefined && source[close] === ']') {
			return { end: close + 1, envName: parsed.value, kind };
		}
	}
	return undefined;
};

const lookupImportMetaEnvValue = (
	name: string,
	options: UserConfigProjectUrlOptions | undefined
): string | undefined => {
	const fromConfigEnv = options?.env?.[name];
	if (typeof fromConfigEnv === 'string' && fromConfigEnv.trim() !== '') {
		return fromConfigEnv.trim();
	}
	const prefixes = normalizeEnvPrefixes(options?.envPrefix);
	const isPublic = prefixes.some((prefix) => name.startsWith(prefix));
	if (!isPublic) {
		return undefined;
	}
	if (options?.readEnv) {
		return options.readEnv(name);
	}
	const fromProcess = process.env[name];
	return typeof fromProcess === 'string' && fromProcess.trim() !== ''
		? fromProcess.trim()
		: undefined;
};

const lookupProcessEnvValue = (name: string): string | undefined => {
	const fromProcess = process.env[name];
	return typeof fromProcess === 'string' && fromProcess.trim() !== ''
		? fromProcess.trim()
		: undefined;
};

const readStaticStringOrEnvValue = (
	source: string,
	valueStart: number,
	options: UserConfigProjectUrlOptions | undefined
): string | undefined => {
	const ch = source[valueStart];
	if (ch === "'" || ch === '"' || ch === '`') {
		const parsed = readStringLiteral(source, valueStart);
		if (
			parsed.value === undefined ||
			!isSimpleValueTerminator(source, parsed.end)
		) {
			return undefined;
		}
		const trimmed = parsed.value.trim();
		return trimmed === '' ? undefined : trimmed;
	}
	const envExpr = readEnvAccessExpression(source, valueStart);
	if (envExpr && isSimpleValueTerminator(source, envExpr.end)) {
		return envExpr.kind === 'import-meta'
			? lookupImportMetaEnvValue(envExpr.envName, options)
			: lookupProcessEnvValue(envExpr.envName);
	}
	return undefined;
};

type PropertyEntry =
	| { kind: 'dynamic-override'; next: number }
	| { kind: 'other'; next: number }
	| { kind: 'static-match'; next: number; value: string };

const inspectModifierProperty = (
	source: string,
	start: number,
	propertyName: string
): PropertyEntry | undefined => {
	let cursor = start;
	let sawModifier = false;
	const first = readPropertyKey(source, cursor);
	if (first.key === 'get' || first.key === 'set' || first.key === 'async') {
		const afterFirst = skipTrivia(source, first.end);
		if (
			source[afterFirst] !== ':' &&
			source[afterFirst] !== '(' &&
			source[afterFirst] !== ',' &&
			source[afterFirst] !== '}'
		) {
			sawModifier = true;
			cursor = afterFirst;
		}
	}
	if (source[cursor] === '*') {
		sawModifier = true;
		cursor = skipTrivia(source, cursor + 1);
	}
	if (!sawModifier) {
		return undefined;
	}
	if (source[cursor] === '[') {
		return { kind: 'dynamic-override', next: cursor };
	}
	const target = readPropertyKey(source, cursor);
	return target.key === propertyName
		? { kind: 'dynamic-override', next: cursor }
		: { kind: 'other', next: cursor };
};

const inspectPropertyEntry = (
	source: string,
	start: number,
	propertyName: string,
	options: UserConfigProjectUrlOptions | undefined
): PropertyEntry => {
	const ch = source[start] ?? '';
	if (ch === '[' || source.startsWith('...', start)) {
		return { kind: 'dynamic-override', next: start };
	}
	const modified = inspectModifierProperty(source, start, propertyName);
	if (modified !== undefined) {
		return modified;
	}
	const { end, key } = readPropertyKey(source, start);
	if (key === undefined) {
		return { kind: 'other', next: start };
	}
	const afterKey = skipTrivia(source, end);
	if (source[afterKey] === ':' && source[afterKey + 1] !== ':') {
		const valueStart = skipTrivia(source, afterKey + 1);
		if (key !== propertyName) {
			return { kind: 'other', next: valueStart };
		}
		const value = readStaticStringOrEnvValue(source, valueStart, options);
		return value === undefined
			? { kind: 'dynamic-override', next: valueStart }
			: { kind: 'static-match', next: valueStart, value };
	}
	return key === propertyName
		? { kind: 'dynamic-override', next: afterKey }
		: { kind: 'other', next: start };
};

const readTopLevelStringProperty = (
	source: string,
	objectOpenIndex: number,
	propertyName: string,
	options: UserConfigProjectUrlOptions | undefined
): StaticUserConfigProjectUrlResult => {
	const state: ScanState = { canRegex: true, depth: 0 };
	let i = objectOpenIndex + 1;
	let atPropStart = true;
	let found: string | undefined;
	let hasDynamicOverride = false;
	while (i < source.length) {
		i = skipTrivia(source, i);
		if (i >= source.length) {
			break;
		}
		const ch = source[i] ?? '';
		if (state.depth === 0 && ch === '}') {
			if (found !== undefined) {
				return { kind: 'value', value: found };
			}
			return hasDynamicOverride ? { kind: 'dynamic' } : { kind: 'absent' };
		}
		if (state.depth === 0 && atPropStart) {
			const entry = inspectPropertyEntry(source, i, propertyName, options);
			if (entry.kind === 'static-match') {
				found = entry.value;
				hasDynamicOverride = false;
			} else if (entry.kind === 'dynamic-override') {
				found = undefined;
				hasDynamicOverride = true;
			}
			atPropStart = false;
			if (entry.next > i) {
				i = entry.next;
				state.canRegex = true;
				continue;
			}
		}
		if (state.depth === 0 && ch === ',') {
			atPropStart = true;
			state.canRegex = true;
			i += 1;
			continue;
		}
		i = stepToken(source, i, state).next;
	}
	return { kind: 'dynamic' };
};

/**
 * Synchronously inspects an `inth.config.*` file for a top-level `projectUrl`
 * without executing it.
 *
 * Returns `{ kind: 'value', value }` when resolved statically,
 * `{ kind: 'absent' }` when the default-exported object has no `projectUrl` and
 * no spreads/computed keys that could introduce one, or `{ kind: 'dynamic' }`
 * when evaluation is required.
 */
export const inspectStaticUserConfigProjectUrl =
	function inspectStaticUserConfigProjectUrl(
		file: string,
		options?: UserConfigProjectUrlOptions
	): StaticUserConfigProjectUrlResult {
		let source: string;
		try {
			source = readFileSync(file, 'utf8');
		} catch {
			return { kind: 'absent' };
		}
		const objectIndex = findDefaultExportObjectStart(source);
		if (objectIndex === undefined) {
			return { kind: 'dynamic' };
		}
		return readTopLevelStringProperty(
			source,
			objectIndex,
			'projectUrl',
			options
		);
	};

/**
 * Synchronously reads a static top-level `projectUrl` (string literal or simple
 * `import.meta.env.*` / `process.env.*` reference) from the default export of
 * an `inth.config.*` file, without importing the file.
 */
export const readStaticUserConfigProjectUrl =
	function readStaticUserConfigProjectUrl(
		file: string,
		options?: UserConfigProjectUrlOptions
	): string | undefined {
		const inspected = inspectStaticUserConfigProjectUrl(file, options);
		return inspected.kind === 'value' ? inspected.value : undefined;
	};

interface ViteServerLike {
	close: () => Promise<void>;
	ssrLoadModule: (url: string) => Promise<Record<string, unknown>>;
}

type CreateViteServer = (
	config: Record<string, unknown>
) => Promise<ViteServerLike>;

const resolveVitePath = (root: string): string | undefined => {
	for (const anchor of [join(root, 'package.json'), import.meta.url]) {
		try {
			return createRequire(anchor).resolve('vite');
		} catch {
			// Try the next resolution anchor.
		}
	}
	return undefined;
};

const resolveViteCreateServer = async (
	root: string
): Promise<CreateViteServer | undefined> => {
	const resolved = resolveVitePath(root);
	if (!resolved) {
		return undefined;
	}
	try {
		const mod = (await import(pathToFileURL(resolved).href)) as {
			createServer?: CreateViteServer;
		};
		return typeof mod.createServer === 'function'
			? mod.createServer
			: undefined;
	} catch {
		return undefined;
	}
};

const extractProjectUrlFromModule = (loaded: unknown): string | undefined => {
	if (typeof loaded !== 'object' || loaded === null) {
		return undefined;
	}
	const mod = loaded as { default?: unknown };
	const config = mod.default ?? mod;
	if (typeof config !== 'object' || config === null) {
		return undefined;
	}
	const raw = (config as { projectUrl?: unknown }).projectUrl;
	if (typeof raw !== 'string') {
		return undefined;
	}
	const trimmed = raw.trim();
	return trimmed === '' ? undefined : trimmed;
};

const envDefinesFrom = (
	env: Record<string, unknown> | undefined
): Record<string, string> => {
	const defines: Record<string, string> = {};
	for (const [key, value] of Object.entries(env ?? {})) {
		if (typeof value === 'string' && /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(key)) {
			defines[`import.meta.env.${key}`] = JSON.stringify(value);
		}
	}
	return defines;
};

const loadViaViteSsr = async (
	file: string,
	options: UserConfigProjectUrlOptions | undefined
): Promise<{ evaluated: boolean; value: string | undefined }> => {
	const root = options?.root ?? dirname(file);
	const createServer = await resolveViteCreateServer(root);
	if (!createServer) {
		return { evaluated: false, value: undefined };
	}
	const stubId = '\0inth:config-eval-stub';
	const server = await createServer({
		appType: 'custom',
		configFile: false,
		define: envDefinesFrom(options?.env),
		envDir: options?.envDir === undefined ? root : options.envDir,
		envPrefix: normalizeEnvPrefixes(options?.envPrefix),
		logLevel: 'silent',
		mode: options?.mode ?? 'production',
		optimizeDeps: { noDiscovery: true },
		plugins: [
			{
				enforce: 'pre',
				load(id: string) {
					return id === stubId ? 'export default {};' : undefined;
				},
				name: 'inth:config-eval-stub',
				resolveId(id: string) {
					// Config files importing framework barrels (such as `@inth/svelte`)
					// pull transitive component/style modules that `defineConsentConfig`
					// does not execute.
					return /\.(?:svelte|vue|css)(?:\?.*)?$/u.test(id)
						? stubId
						: undefined;
				},
			},
		],
		resolve: options?.alias ? { alias: options.alias } : undefined,
		root,
		server: { middlewareMode: true, ws: false },
		// Process `@inth/*` through Vite SSR so npm-installed `@inth/svelte`
		// does not bypass `inth:config-eval-stub` and hand `.svelte` files to Node.
		ssr: { noExternal: [/^@inth\//u] },
	});
	try {
		return {
			evaluated: true,
			value: extractProjectUrlFromModule(await server.ssrLoadModule(file)),
		};
	} finally {
		await server.close();
	}
};

/**
 * Evaluates `inth.config.*` to read its `projectUrl`, distinguishing a config
 * that omits `projectUrl` (`'absent'`) from an evaluation failure (`'error'`).
 */
export const loadUserConfigProjectUrlResult =
	async function loadUserConfigProjectUrlResult(
		file: string,
		options?: UserConfigProjectUrlOptions
	): Promise<UserConfigProjectUrlLoadResult> {
		const inspected = inspectStaticUserConfigProjectUrl(file, options);
		if (inspected.kind === 'value') {
			return inspected;
		}
		if (inspected.kind === 'absent') {
			return inspected;
		}
		let viteError: unknown;
		try {
			const fromVite = await loadViaViteSsr(file, options);
			if (fromVite.evaluated) {
				return fromVite.value === undefined
					? { kind: 'absent' }
					: { kind: 'value', value: fromVite.value };
			}
		} catch (error) {
			viteError = error;
		}
		try {
			const url = pathToFileURL(file);
			try {
				url.searchParams.set('t', String(statSync(file).mtimeMs));
			} catch {
				// Ignore stat errors; dynamic import below will surface missing files.
			}
			const value = extractProjectUrlFromModule(await import(url.href));
			return value === undefined
				? { kind: 'absent' }
				: { kind: 'value', value };
		} catch (error) {
			const cause = viteError ?? error;
			const reason = cause instanceof Error ? cause.message : String(cause);
			return { kind: 'error', reason };
		}
	};

/**
 * Chooses the build-time/generated backend URL between a shared `inth.config.*`
 * `projectUrl` and the environment variable URL: an absolute `inth.config.*`
 * URL wins over the environment, while a relative same-origin path (such as
 * `'/api/inth'`) preserves the upstream environment URL so the build can fetch
 * the manifest and consent routes can proxy to it.
 */
export const pickSharedProjectUrl = function pickSharedProjectUrl(
	configUrl: string | undefined,
	envUrl: string | undefined
): string | undefined {
	if (configUrl !== undefined && !configUrl.startsWith('/')) {
		return configUrl;
	}
	return envUrl ?? configUrl;
};

/**
 * Reads `projectUrl` from the app's `inth.config.*` file, returning `undefined`
 * when omitted or unreadable.
 */
export const loadUserConfigProjectUrl = async function loadUserConfigProjectUrl(
	file: string,
	options?: UserConfigProjectUrlOptions
): Promise<string | undefined> {
	const result = await loadUserConfigProjectUrlResult(file, options);
	return result.kind === 'value' ? result.value : undefined;
};
