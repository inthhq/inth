/**
 * Keeps `mode.type`, `mode.resolve` and `routePrefix` at the values the
 * build used. Nitro applies variables such as
 * `NUXT_PUBLIC_INTH_ROUTE_PREFIX` and `NUXT_PUBLIC_INTH_MODE_TYPE` to each
 * request's runtime config, which the server render reads and sends to the
 * browser. From these three the build chose where the consent route is
 * mounted, which snapshot each bundle holds and which code the browser
 * loads, so they cannot change at runtime. The other mode fields, such as
 * `manifestUrl` and `projectUrl`, the server reads at runtime, so they stay
 * overridable.
 *
 * @internal
 */
import type { NuxtMode } from '../nuxt-mode';

/** The options the build used. */
export interface BuiltOptions {
	/** The mode as data, without its snapshot. */
	mode: NuxtMode;
	/** Where the consent route is mounted, or `false` for none. */
	routePrefix: string | false;
}

/**
 * The options a runtime override cannot change: `mode.type` and `routePrefix`.
 */
export type BuiltOptionName = 'routePrefix' | 'type';

/** The part of the runtime config the step reads and writes. */
export interface BuiltOptionsRuntimeConfig {
	public: { inth?: Record<string, unknown> };
}

/** The variable Nitro maps onto each option, as a deployment sets it. */
const VARIABLES: Record<BuiltOptionName, string> = {
	routePrefix: 'NUXT_PUBLIC_INTH_ROUTE_PREFIX',
	type: 'NUXT_PUBLIC_INTH_MODE_TYPE',
};

/** The order options are checked and reported in. */
const OPTION_NAMES: readonly BuiltOptionName[] = ['type', 'routePrefix'];

/** The environment variable that overrides an option at runtime. */
export const buildOptionVariable = function buildOptionVariable(
	name: BuiltOptionName
): string {
	return VARIABLES[name];
};

/** An option's value in an `inth` config; `undefined` when it is unset. */
const readOption = function readOption(
	inth: { mode?: unknown; routePrefix?: unknown },
	name: BuiltOptionName
): unknown {
	if (name === 'routePrefix') {
		return inth.routePrefix;
	}
	const { mode } = inth;
	return typeof mode === 'object' && mode !== null
		? (mode as Record<string, unknown>)[name]
		: undefined;
};

/**
 * The built value of an option.
 *
 * @returns The value; `undefined` for a `resolve` the build left out.
 */
export const readBuiltOption = function readBuiltOption(
	built: BuiltOptions,
	name: BuiltOptionName
): unknown {
	return readOption(built, name);
};

/**
 * Logs that a runtime override of `name` is ignored, and how to change it.
 */
export const warnBuildOption = function warnBuildOption(
	built: BuiltOptions,
	name: BuiltOptionName
): void {
	const label = name === 'routePrefix' ? name : `mode.${name}`;
	console.warn(
		`[@inth/vue] ${buildOptionVariable(name)} is ignored: the build fixed \`inth.${label}\` as ${JSON.stringify(readBuiltOption(built, name) ?? null)}. Set it in nuxt.config.ts and rebuild.`
	);
};

/**
 * The fixed options a runtime config no longer matches. A change to another
 * mode field, such as `manifestUrl`, is not an override.
 *
 * @param inth - The `public.inth` runtime config, after Nitro applied the
 * environment.
 */
export const findOverriddenOptions = function findOverriddenOptions(
	inth: Record<string, unknown> | undefined,
	built: BuiltOptions
): BuiltOptionName[] {
	if (!inth) {
		return [];
	}
	return OPTION_NAMES.filter(
		(name) => readOption(inth, name) !== readOption(built, name)
	);
};

/**
 * Writes the fixed options back over a runtime override: `mode.type`,
 * `mode.resolve` (removed when the build had none) and `routePrefix`. The
 * request keeps every other mode field it has.
 *
 * @param runtimeConfig - The request's runtime config, changed in place.
 */
export const pinBuildOptions = function pinBuildOptions(
	runtimeConfig: BuiltOptionsRuntimeConfig,
	built: BuiltOptions
): void {
	const { inth } = runtimeConfig.public;
	if (!inth) {
		return;
	}
	const mode: Record<string, unknown> =
		typeof inth.mode === 'object' && inth.mode !== null
			? (inth.mode as Record<string, unknown>)
			: {};
	mode.type = built.mode.type;
	inth.mode = mode;
	inth.routePrefix = built.routePrefix;
};

/**
 * A check for each request's runtime config. Platforms such as Cloudflare
 * apply environment bindings per request, after server plugins start, so
 * the check runs on every request instead of once at startup. It pins the
 * built options back when an override is present, and reports each
 * overridden option once.
 *
 * @param warn - Receives the name of each option the first time it is
 * overridden.
 */
export const createBuildOptionsGuard = function createBuildOptionsGuard(
	built: BuiltOptions,
	warn: (name: BuiltOptionName) => void
): (runtimeConfig: BuiltOptionsRuntimeConfig) => void {
	const warned = new Set<BuiltOptionName>();
	return (runtimeConfig) => {
		const overridden = findOverriddenOptions(runtimeConfig.public.inth, built);
		if (overridden.length === 0) {
			return;
		}
		for (const name of overridden) {
			if (!warned.has(name)) {
				warned.add(name);
				warn(name);
			}
		}
		pinBuildOptions(runtimeConfig, built);
	};
};
