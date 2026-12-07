import { pluginReact } from '@rsbuild/plugin-react';
import { defineConfig } from '@rslib/core';

import { compactModuleMinify } from '../sdk/shared/rslib-modules';
import {
	getRsdoctorPlugins,
	standardExcludePatterns,
	standardSourceEntries,
} from '../sdk/shared/rslib-utils';

export default defineConfig({
	lib: [
		{
			bundle: false,
			dts: {
				distPath: './dist-types',
			},
			format: 'esm',
			output: {
				externals: [
					/^#nitro\//u,
					'nitro-core',
					'nitro-ui-renderer',
					'nitro-mmkv',
				],
			},
			source: {
				entry: {
					'**': standardSourceEntries,
				},
				exclude: [...standardExcludePatterns, 'src/specs/**'],
			},
		},
	],
	output: {
		cleanDistPath: true,
		minify: compactModuleMinify,
		target: 'web',
	},
	plugins: [pluginReact()],
	tools: {
		rspack: {
			plugins: [...getRsdoctorPlugins()],
		},
	},
});
