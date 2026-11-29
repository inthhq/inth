import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, lazyPlugins } from 'vite-plus';

import { mockV2Backend } from './mock/plugin';

export default defineConfig({
	plugins: lazyPlugins(() => [
		tailwindcss(),
		tanstackStart(),
		react(),
		mockV2Backend(),
	]),
	resolve: {
		dedupe: ['react', 'react-dom'],
	},
});
