/**
 * Nitro v3 plugin: applies the c15t project URL variables to the server's
 * runtime config. Nitro v2 (Nuxt 3 and 4) runs
 * `./legacy-project-url.legacy.nuxt` instead. See
 * `./apply-legacy-project-url`.
 *
 * Nitro v3 keeps one runtime config for the server, where Nitro v2 gave each
 * request a copy, so applying the variables again on a later request changes
 * nothing.
 */
import { useRuntimeConfig, useServerHooks } from 'nuxt/server';

import variables from '#inth/legacy-project-url-env';

import { applyLegacyProjectUrl } from './apply-legacy-project-url';
import type { LegacyProjectUrlRuntimeConfig } from './apply-legacy-project-url';

/** Nitro's `request` hook, which `nuxt/server` does not type. */
interface RequestHooks {
	hook: (name: 'request', listener: () => void) => void;
}

const applyLegacyProjectUrlEnv = function applyLegacyProjectUrlEnv(): void {
	const env = globalThis.process?.env ?? {};
	if (!variables.some(({ legacy }) => env[legacy])) {
		return;
	}
	(useServerHooks() as unknown as RequestHooks).hook('request', () => {
		applyLegacyProjectUrl(
			useRuntimeConfig() as unknown as LegacyProjectUrlRuntimeConfig,
			env,
			variables
		);
	});
};

export default applyLegacyProjectUrlEnv;
