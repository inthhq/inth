import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite-plus';

/**
 * The compiled `import` entries: DOM output for tools that do not know the
 * `solid` export condition. An app built with Solid's Vite plugin takes the
 * JSX source under `dist/source` instead and compiles it for its own
 * target, which is what makes server rendering and hydration work.
 */
export default defineConfig({
	build: {
		lib: {
			entry: {
				'consent-gate': 'src/consent-gate.ts',
				devtools: 'src/devtools.ts',
				iab: 'src/iab.ts',
				index: 'src/index.ts',
				'panel-trigger': 'src/panel-trigger.ts',
				preferences: 'src/preferences.ts',
				primitives: 'src/primitives.ts',
				'privacy-choices-link': 'src/privacy-choices-link.ts',
				prompt: 'src/prompt.ts',
				server: 'src/server.ts',
				testing: 'src/testing.ts',
				// Runs in Node while an app's Vite builds: no `solid` condition
				// in its export, and nothing from `solid-js` in its imports.
				vite: 'src/vite.ts',
			},
			formats: ['es'],
		},
		minify: false,
		rolldownOptions: {
			external: [/^solid-js(?:\/|$)/u, /^@solidjs\/web(?:\/|$)/u, /^@inth\//u],
			output: {
				chunkFileNames: 'chunks/[name]-[hash].js',
				entryFileNames: '[name].js',
			},
		},
		target: 'esnext',
	},
	plugins: [solid()],
});
