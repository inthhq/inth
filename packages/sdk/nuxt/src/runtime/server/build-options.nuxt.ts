/**
 * Nitro v3 plugin: ignores runtime overrides of what the build fixed. Nitro
 * v2 (Nuxt 3 and 4) runs `./build-options.legacy.nuxt` instead, which
 * describes the check.
 *
 * Nitro v3 keeps one runtime config for the server, where Nitro v2 gave each
 * request a copy. The check still runs on every request, for a platform that
 * applies the environment after this plugin starts.
 */
import { useRuntimeConfig, useServerHooks } from 'nuxt/server';

import built from '#@inth/sdk/build-options';

import {
	createBuildOptionsGuard,
	warnBuildOption,
} from './build-options.model';
import type { BuiltOptionsRuntimeConfig } from './build-options.model';

/** Nitro's `request` hook, which `nuxt/server` does not type. */
interface RequestHooks {
	hook: (name: 'request', listener: () => void) => void;
}

const guardBuildOptions = function guardBuildOptions(): void {
	const guard = createBuildOptionsGuard(built, (name) => {
		warnBuildOption(built, name);
	});
	(useServerHooks() as unknown as RequestHooks).hook('request', () => {
		guard(useRuntimeConfig() as unknown as BuiltOptionsRuntimeConfig);
	});
};

export default guardBuildOptions;
