// #region docs:vite-config
import { consentManifest } from '@inth/solid/vite';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [solid(), consentManifest()],
});
// #endregion docs:vite-config
