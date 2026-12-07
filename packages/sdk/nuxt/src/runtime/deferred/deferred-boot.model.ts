/**
 * Server side of the Nuxt plugin's deferred engine: whether the browser may
 * render this visitor from the server's first paint and load the consent
 * engine later (`create-deferred-context.ts`), and the manifest key of the
 * engine chunk.
 *
 * @packageDocumentation
 * @internal
 */
import {
	firstPaintGateView,
	isFirstPaintRemoteScriptOpen,
	isFirstPaintScriptOpen,
} from '@inth/sdk/session';
import type { NuxtFirstPaint } from '@inth/vue/runtime/session-first-paint.model.js';
import type { RuntimeConsentConfig } from '@inth/vue/runtime/vue-consent-kernel-context.model.js';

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

/**
 * Whether a Nuxt server render can defer loading the policies session engine
 * chunk until after hydration / first user interaction.
 *
 * @internal
 */
export const canDeferSessionEngine = function canDeferSessionEngine(
	firstPaint: NuxtFirstPaint,
	config: Partial<RuntimeConsentConfig>
): boolean {
	if (firstPaint.payload.firstLayer !== 'choice') {
		return false;
	}
	if (
		config.consentSource ||
		(config.networkBlocker && config.networkBlocker.enabled !== false) ||
		config.clearOnRevocation ||
		config.gpp ||
		config.experiment ||
		(config.iab &&
			(typeof config.iab !== 'object' || config.iab.enabled !== false)) ||
		firstPaint.init.policy.adapters.some((a) => a.kind === 'iab-tcf')
	) {
		return false;
	}
	const payload =
		firstPaint.payload.registration === undefined
			? {
					...firstPaint.payload,
					registration: firstPaint.init.resolution.registration,
				}
			: firstPaint.payload;
	// Only the engine's loader runs the scripts the Inth server lists, but
	// one that may not run yet waits for the choice, which loads the engine.
	if (config.remoteScripts === true && isFirstPaintRemoteScriptOpen(payload)) {
		return false;
	}
	if (config.scripts?.length) {
		const view = firstPaintGateView(payload);
		const serverStart = config.scriptLoader?.serverStart !== false;
		const needsEngineForScript = config.scripts.some(
			(script) =>
				isFirstPaintScriptOpen(script, view) &&
				!(serverStart && script.serverStart && script.src)
		);
		if (needsEngineForScript) {
			return false;
		}
	}
	return true;
};
