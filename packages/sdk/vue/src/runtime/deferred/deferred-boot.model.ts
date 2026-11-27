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
import type { RuntimeConsentConfig } from '../vue-consent-kernel-context.model';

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

const scriptGateKey = (
	script: NonNullable<RuntimeConsentConfig['scripts']>[number]
): string | undefined => {
	if (script.operation) {
		return script.operation;
	}
	if (script.service) {
		return `service:${script.service}`;
	}
	const purpose = script.purpose ?? script.category;
	return purpose ? `purpose:${purpose}` : undefined;
};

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
	if (config.scripts?.length) {
		const openSet = new Set<string>(firstPaint.payload.open);
		const serverStart = config.scriptLoader?.serverStart !== false;
		const needsEngineForScript = config.scripts.some((script) => {
			const key = scriptGateKey(script);
			const isOpen =
				script.alwaysLoad === true || (key !== undefined && openSet.has(key));
			return isOpen && !(serverStart && script.serverStart && script.src);
		});
		if (needsEngineForScript) {
			return false;
		}
	}
	return true;
};
