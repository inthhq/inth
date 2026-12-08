/**
 * The boot data block the Astro server leaves beside the config: its
 * attribute and session first-paint shape.
 *
 * @internal
 */

import type { FirstPaintPayload } from '@inth/sdk/server';

/** Attribute on the boot data block. @internal */
export const CONSENT_BOOT_ATTRIBUTE = 'data-inth-boot';

/** What the server leaves in the boot data block. @internal */
export interface ConsentBoot {
	/** The server's session first-paint payload, or `null` when unresolved. */
	fp: FirstPaintPayload | null;
	/**
	 * Whether the engine may load after the page, as far as the server can
	 * tell (see `canDeferEngine` in `../banner/deferred-boot.model`).
	 */
	d: boolean;
	/** Whether the resolved policy carries the `iab-tcf` adapter. */
	iab?: boolean;
	/** Whether the page ships a build-time static banner revealed by prefetched `/init`. */
	sb?: boolean;
	/** Resolved ISO territory code, if known. */
	t?: string | null;
}
