import react from '@vitejs/plugin-react';
import { defineConfig, lazyPlugins } from 'vite-plus';

import { mockV2Backend } from './mock/plugin';

export default defineConfig({
	plugins: lazyPlugins(() => [react(), mockV2Backend()]),
});
