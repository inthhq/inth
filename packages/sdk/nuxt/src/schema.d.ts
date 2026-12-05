import type { ConsentConfig } from '@inth/vue';

import type { ModuleOptions } from './nuxt-options';

// `app.config.ts` is typed by the `CustomAppConfig` and `AppConfigInput`
// augmentations in `module.ts`, which ship with the module's declarations.
declare module 'nuxt/schema' {
	interface NuxtConfig {
		inth?: ModuleOptions;
	}
	interface PublicRuntimeConfig {
		/** `NUXT_PUBLIC_INTH_PROJECT_URL` replaces `projectUrl`. */
		inth?: Partial<ConsentConfig>;
	}
}

export {};
