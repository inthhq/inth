import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StorybookConfig } from '@storybook/svelte-vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { mergeConfig } from 'vite';

const storybookDir = path.dirname(fileURLToPath(import.meta.url));
const ui = (...segments: string[]) =>
	path.resolve(storybookDir, '../../../packages/sdk/ui/src', ...segments);

const config: StorybookConfig = {
	addons: ['@storybook/addon-a11y'],
	framework: {
		name: '@storybook/svelte-vite',
		options: {
			docgen: false,
		},
	},
	stories: ['../src/**/*.stories.@(ts|js)'],
	viteFinal: (configLocal) =>
		mergeConfig(configLocal, {
			// Keep the same alpha precision as the sheets rendered by the SDK.
			build: { cssMinify: false },
			plugins: [svelte()],
			resolve: {
				alias: [
					{
						find: /^@inth\/conformance\/(?<capture1>.*)$/u,
						replacement: path.resolve(
							storybookDir,
							'../../../internals/conformance/src/$1'
						),
					},
					// The contract-2 session stories build sessions on mocked v2 routes.
					{
						find: /^@inth\/sdk-core\/session$/u,
						replacement: path.resolve(
							storybookDir,
							'../../../packages/sdk/core/src/session/index.ts'
						),
					},
					{
						find: /^inth$/u,
						replacement: path.resolve(
							storybookDir,
							'../../../packages/sdk/core/src/index.ts'
						),
					},
					{
						find: /^~\/(?<capture1>.+)$/u,
						replacement: path.resolve(
							storybookDir,
							'../../../packages/sdk/core/src/$1'
						),
					},
					{
						find: /^@inth\/svelte$/u,
						replacement: path.resolve(
							storybookDir,
							'../../../packages/sdk/svelte/src/lib/index.ts'
						),
					},
					{
						find: /^@inth\/sdk\/ui\/primitives\/data-state$/u,
						replacement: ui('primitives', 'data-state.ts'),
					},
					{
						find: /^@inth\/sdk\/ui\/primitives\/(?<capture1>.+)$/u,
						replacement: ui('primitives', '$1', 'index.ts'),
					},
					{
						find: /^@inth\/sdk\/ui\/primitives$/u,
						replacement: ui('primitives', 'index.ts'),
					},
					{
						find: /^@inth\/sdk\/ui\/styles\/primitives\/(?<capture1>.+)\.module\.js$/u,
						replacement: ui('styles', 'primitives', '$1.module.css'),
					},
					{
						find: /^@inth\/sdk\/ui\/styles\/primitives\/(?<capture1>.+)$/u,
						replacement: ui('styles', 'primitives', '$1.ts'),
					},
					{
						find: /^@inth\/sdk\/ui\/styles\/primitives$/u,
						replacement: ui('styles', 'primitives', 'index.ts'),
					},
					{
						find: /^@inth\/sdk\/ui\/theme$/u,
						replacement: ui('theme', 'index.ts'),
					},
					{
						find: /^@inth\/sdk\/ui\/utils\/(?<capture1>.+)$/u,
						replacement: ui('utils', '$1.ts'),
					},
					{
						find: /^@inth\/sdk\/translations$/u,
						replacement: path.resolve(
							storybookDir,
							'../../../packages/sdk/translations/src/index.ts'
						),
					},
				],
			},
		}),
};

export default config;
