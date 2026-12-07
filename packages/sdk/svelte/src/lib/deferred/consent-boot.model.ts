/**
 * The boot data the SvelteKit `InthProvider` leaves in the server HTML:
 * its attribute, shape, and markup, carrying the policies first-paint state.
 *
 * @packageDocumentation
 * @internal
 */
import type { SerializedFirstPaint } from '../first-paint.model';

/** Attribute on the `<script type="application/json">` element. @internal */
export const CONSENT_BOOT_ATTRIBUTE = 'data-inth-boot';

/** What the server leaves. Short keys: it travels in every page. @internal */
export interface RootBoot {
	/** The server-resolved policies first paint. */
	f: SerializedFirstPaint;
	/** `1` when the engine may wait for the page (see `plan-server-boot.ts`). */
	d?: 1;
}

/**
 * The element's markup: what the server renders after the root's children,
 * and what the browser renders over it, so hydration adopts it unchanged.
 *
 * @param json - The boot, as JSON with `<` escaped.
 * @internal
 */
export const bootMarkup = (json: string): string =>
	`<script type="application/json" ${CONSENT_BOOT_ATTRIBUTE}>${json}</script>`;
