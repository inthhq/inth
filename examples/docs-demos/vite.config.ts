import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const { demos } = JSON.parse(
	readFileSync(new URL('demos.json', import.meta.url), 'utf8')
) as { demos: { name: string }[] };

// One page per demo in demos.json, built to dist/<name>.html: the docs frame
// `<demo host>/<commit>/<name>.html`. `base: './'` keeps the asset links
// relative, so a build serves from any commit folder.
export default defineConfig({
	base: './',
	build: {
		rollupOptions: {
			input: Object.fromEntries(
				demos.map(({ name }) => [
					name,
					fileURLToPath(new URL(`${name}.html`, import.meta.url)),
				])
			),
		},
	},
	plugins: [react()],
});
