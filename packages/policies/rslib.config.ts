import { defineConfig } from '@rslib/core';

export default defineConfig({
	lib: [
		{
			bundle: false,
			dts: { distPath: './dist-types' },
			format: 'esm',
			outBase: './src',
		},
	],
	output: { cleanDistPath: true, target: 'web' },
	source: {
		entry: {
			index: ['./src/**/*.ts', '!./src/**/__tests__/**', '!./src/**/*.test.ts'],
		},
	},
});
