/**
 * Ambient declaration for Nitrogen's generated `#nitro/InthNitro` runtime
 * module, which is produced by `nitro-ui prepare` inside host apps.
 */

declare module '#nitro/InthNitro' {
	import type { InthNitro as InthNitroInstance } from '../src/specs/InthNitro.nitro';

	export const InthNitro: new () => InthNitroInstance;
}
