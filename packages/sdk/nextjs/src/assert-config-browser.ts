/**
 * Browser build of `#assert-config`: skips server-side config validation so
 * `@inth/sdk/server` never enters browser bundles (see `./assert-config`).
 *
 * @internal
 */

import type { ConsentConfig } from './config';

/** No-op in the browser; validation runs on the server and at build time. @internal */
export const assertConsentConfig = function assertConsentConfig(
	_config: ConsentConfig
): void {
	// Validated at build time and during server rendering.
};
