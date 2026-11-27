/**
 * Drop each `// @hide-next-line` comment and the line after it. The
 * showcase examples mark the lines that only keep the iframes apart, so
 * the code panels show what an app would write.
 */
export const stripHiddenLines = (source: string) => {
	const lines = source.split('\n');
	const kept: string[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		if (lines[index]?.trim() === '// @hide-next-line') {
			index += 1;
		} else {
			kept.push(lines[index] ?? '');
		}
	}
	return kept.join('\n').trim();
};
