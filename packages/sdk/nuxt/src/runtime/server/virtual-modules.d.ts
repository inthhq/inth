/** The Nitro virtuals the module registers for its server routes and plugins. */

/** A Nitro virtual the module registers for its consent route. */
declare module '#inth/manifest-snapshot' {
	import type { V3Manifest } from '@inth/sdk/schema/v3';

	/** The server schema-3 manifest snapshot, or `undefined` without one. */
	const manifest: V3Manifest | undefined;
	export default manifest;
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
