// #region docs:static-config
import { hosted } from '@inth/nuxt';

export default defineNuxtConfig({
	compatibilityDate: '2026-07-04',
	inth: {
		// A static host has no server: ask the hosted backend for each visitor.
		mode: hosted(),
		routePrefix: false,
	},
	modules: ['@inth/nuxt'],
	ssr: false,
});
// #endregion docs:static-config
