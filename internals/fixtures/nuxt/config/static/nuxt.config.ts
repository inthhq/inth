import { hosted } from '@inth/nuxt';
import { defineNuxtConfig } from 'nuxt/config';

export default defineNuxtConfig({
	inth: {
		// No server: ask the hosted backend directly.
		mode: hosted(),
		projectUrl: 'https://your-project.inth.app',
		routePrefix: false,
	},
	modules: ['@inth/nuxt'],
	ssr: false,
});
