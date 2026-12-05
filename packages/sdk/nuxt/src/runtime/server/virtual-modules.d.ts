/** The Nitro virtuals and Nuxt templates the module registers for its runtime. */

/** A Nitro virtual the module registers for its consent route. */
declare module '#inth/manifest-snapshot' {
	import type { V3Manifest } from '@inth/sdk/schema/v3';

	/** The server schema-3 manifest snapshot, or `undefined` without one. */
	const manifest: V3Manifest | undefined;
	export default manifest;
}

/** A Nuxt template the server render reads without a consent route. */
declare module '#@inth/sdk/server-manifest-snapshot' {
	import type { V3Manifest } from '@inth/sdk/schema/v3';

	/** The server schema-3 manifest snapshot, or `undefined` without one. */
	const manifest: V3Manifest | undefined;
	export default manifest;
}

/** A Nuxt template the browser reads in `manifest({ resolve: 'browser' })`. */
declare module '#inth/client-manifest-snapshot' {
	import type { V3Manifest } from '@inth/sdk/schema/v3';

	/** The schema-3 manifest snapshot for browser resolution; `undefined` in every other mode. */
	const manifest: V3Manifest | undefined;
	export default manifest;
}

/** A Nitro virtual the module fills from the client manifest. */
declare module '#inth/banner-preload-files' {
	/** The stock banner's own files (`bannerOnlyFiles`). */
	const files: readonly string[];
	export default files;
}

/** A Nitro virtual the module registers for its build options plugin. */
declare module '#@inth/sdk/build-options' {
	import type { BuiltOptions } from './build-options.model';

	/** The `mode` and `routePrefix` the build used. */
	const built: BuiltOptions;
	export default built;
}

/** A Nitro virtual the module registers for its legacy project URL plugin. */
declare module '#inth/legacy-project-url-env' {
	import type { LegacyProjectUrlEnv } from './apply-legacy-project-url';

	/** The c15t variables the server still applies. */
	const variables: readonly LegacyProjectUrlEnv[];
	export default variables;
}
