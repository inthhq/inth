/**
 * A small syntax highlighter for the showcase code panels. It knows enough
 * TSX, TS and CSS to color the example files, and adds no dependency.
 * Each token becomes a `<span class="tok-…">`; globals.css colors them for
 * light and dark.
 */

type Language = 'css' | 'ts' | 'tsx';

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

const escapeHtml = (text: string) =>
	text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');

export const highlight = (code: string, language: Language): string => {
	const rules = language === 'css' ? cssRules : scriptRules;
	let html = '';
	let plain = '';
	let index = 0;

	while (index < code.length) {
		let matched = false;

		for (const [kind, pattern] of rules) {
			pattern.lastIndex = index;
			const match = pattern.exec(code);
			if (match && match[0].length > 0) {
				html += `${escapeHtml(plain)}<span class="tok-${kind}">${escapeHtml(match[0])}</span>`;
				plain = '';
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

	return `<pre><code>${html}${escapeHtml(plain)}</code></pre>`;
};
