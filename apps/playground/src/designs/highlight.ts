/**
 * A small syntax highlighter for the playground code panels. It knows enough
 * TSX, TS and CSS to color the example files, and adds no dependency.
 * Each token renders as a `<span className="tok-…">`; styles.css colors them
 * for light and dark.
 */

export type CodeLanguage = 'css' | 'ts' | 'tsx';

export interface HighlightToken {
	kind: string | null;
	text: string;
}

type Rule = [kind: string, pattern: RegExp];

const scriptRules: Rule[] = [
	['comment', /\/\/[^\n]*|\/\*[\s\S]*?\*\//uy],
	['string', /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/uy],
	['tag', /<\/?[A-Za-z][\w.]*/uy],
	[
		'keyword',
		/\b(?:import|from|export|default|function|return|const|let|if|else|null|undefined|true|false|as|type|interface|async|await|new|typeof)\b/uy,
	],
	['number', /\b\d[\d_.]*\b/uy],
	['attr', /\b[A-Za-z][\w-]*(?==)/uy],
	['prop', /\b[A-Za-z_$][\w$]*(?=\??\s*:(?!:))/uy],
	['fn', /\b[A-Za-z_$][\w$]*(?=\()/uy],
];

const cssRules: Rule[] = [
	['comment', /\/\*[\s\S]*?\*\//uy],
	['string', /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/uy],
	['keyword', /@[\w-]+/uy],
	['prop', /(?<=^\s+)-{0,2}[\w-]+(?=\s*:)/muy],
	['number', /#[\da-fA-F]{3,8}\b|-?\b\d[\d.]*(?:px|rem|em|ms|s|%)?/uy],
	['fn', /\b[\w-]+(?=\()/uy],
	['keyword', /::?[\w-]+/uy],
	['attr', /--[\w-]+/uy],
];

export const tokenize = (
	code: string,
	language: CodeLanguage
): HighlightToken[] => {
	const rules = language === 'css' ? cssRules : scriptRules;
	const tokens: HighlightToken[] = [];
	let plain = '';
	let index = 0;

	while (index < code.length) {
		let matched = false;

		for (const [kind, pattern] of rules) {
			pattern.lastIndex = index;
			const match = pattern.exec(code);
			if (match && match[0].length > 0) {
				if (plain.length > 0) {
					tokens.push({ kind: null, text: plain });
					plain = '';
				}
				tokens.push({ kind, text: match[0] });
				index += match[0].length;
				matched = true;
				break;
			}
		}

		if (!matched) {
			plain += code[index];
			index += 1;
		}
	}

	if (plain.length > 0) {
		tokens.push({ kind: null, text: plain });
	}

	return tokens;
};
