import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StorybookConfig } from 'storybook-solidjs-vite';
import { mergeConfig } from 'vite';

const storybookDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(storybookDir, '../../..');
const solidPackage = (...segments: string[]) =>
	path.resolve(repoRoot, 'packages/sdk/solid/src', ...segments);
const require = createRequire(
	path.resolve(repoRoot, 'packages/sdk/solid/package.json')
);

const config: StorybookConfig = {
	addons: ['@storybook/addon-a11y'],
	// No docs pages, so no component metadata to extract.
	framework: { name: 'storybook-solidjs-vite', options: { docgen: false } },
	stories: ['../src/**/*.stories.@(ts|tsx)'],
	// oxlint-disable-next-line require-await -- Storybook awaits viteFinal.
	viteFinal: async (configLocal) =>
		mergeConfig(configLocal, {
			// Keep the same alpha precision as the sheets rendered by the SDK.
			build: { cssMinify: false },
			resolve: {
				alias: [
					{
						find: /^@inth\/conformance\/(?<capture1>.*)$/u,
						replacement: path.resolve(repoRoot, 'internals/conformance/src/$1'),
					},
					// The mocked v2 routes import the session by its private name. Point
					// it at the copy `@inth/solid` runs, so one session module serves both.
					{
						find: /^@inth\/sdk-core\/session$/u,
						replacement: require.resolve('@inth/sdk/session'),
					},
					// `@inth/solid` from its JSX source, compiled here by Solid's plugin,
					// as an app built with the `solid` export condition compiles it.
					{
						find: /^@inth\/solid\/iab$/u,
						replacement: solidPackage('iab.ts'),
					},
					{
						find: /^@inth\/solid$/u,
						replacement: solidPackage('index.ts'),
					},
				],
			},
		}),
};

export default config;
