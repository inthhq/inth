import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { ShowcaseGallery } from '../../../components/showcase/showcase-gallery';
import type { ShowcaseEntry } from '../../../components/showcase/showcase-gallery';
import { stripHiddenLines } from '../../../lib/showcase-source';
import { highlight } from '../../../showcase/highlight';
import { showcaseExamples } from '../../../showcase/registry';

const examplesDir = path.join(process.cwd(), 'showcase', 'examples');

const languageOf = (file: string) => {
	if (file.endsWith('.css')) {
		return 'css';
	}
	return file.endsWith('.ts') ? 'ts' : 'tsx';
};

const loadEntries = (): Promise<ShowcaseEntry[]> =>
	Promise.all(
		showcaseExamples.map(async (example) => ({
			...example,
			sources: await Promise.all(
				example.files.map(async (file) => {
					const code = stripHiddenLines(
						await readFile(path.join(examplesDir, file), 'utf8')
					);
					return {
						code,
						file,
						html: highlight(code, languageOf(file)),
					};
				})
			),
		}))
	);

const ShowcasePage = async () => (
	<ShowcaseGallery entries={await loadEntries()} />
);

export default ShowcasePage;
