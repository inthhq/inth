/**
 * Server side of the Nuxt plugin's deferred engine: whether the browser may
 * render this visitor from the server's first paint and load the consent
 * engine later (`create-deferred-context.ts`), and the manifest key of the
 * engine chunk.
 *
 * @packageDocumentation
 * @internal
 */
import type { NuxtFirstPaint } from '../session-first-paint.model';

/**
 * Key of the engine chunk in the client manifest the module adds at build
 * time (`preloadDeferredEngine` in `prefetch/preload-deferred-engine.ts`).
 *
 * @internal
 */
export const DEFERRED_ENGINE_MANIFEST_KEY = 'inth:deferred-engine';

/** State the Nuxt payload carries for a deferred browser start. @internal */
export interface NuxtConsentBoot {
	/** The server first paint the page rendered from. */
	firstPaint: NuxtFirstPaint;
}
