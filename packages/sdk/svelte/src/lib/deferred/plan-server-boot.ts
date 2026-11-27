/**
 * Server side of the SvelteKit `InthProvider`'s deferred engine: decides
 * whether the browser may render this visitor from the server's first-paint
 * data and load the consent engine after the page, and writes the boot data.
 *
 * @packageDocumentation
 * @internal
 */
import type { SerializedFirstPaint } from '../first-paint.model';
import { isIABConfigured } from '../lazy-create-iab';
import type { ProviderOptionsInput } from '../resolve-provider-options';
import { bootMarkup } from './consent-boot.model';
import type { RootBoot } from './consent-boot.model';

/** What the server render of `InthProvider` leaves for the browser. */
export interface ServerBoot {
	/** The markup to render after the root's children. */
	html: string;
	/** Whether the browser may load the engine after the page. */
	defer: boolean;
}

const canDeferSessionEngine = function canDeferSessionEngine(
	firstPaint: SerializedFirstPaint,
	options: ProviderOptionsInput
): boolean {
	if (firstPaint.firstLayer === 'none') {
		return false;
	}
	if (
		options.enabled === false ||
		options.persistence === false ||
		options.consentSource ||
		options.experiment ||
		options.gpp ||
		isIABConfigured(options.iab) ||
		(options.networkBlocker && options.networkBlocker.enabled !== false) ||
		firstPaint.init.policy.adapters.some((a) => a.kind === 'iab-tcf')
	) {
		return false;
	}
	const serverStart = options.scriptLoader?.serverStart !== false;
	const openSet = new Set<string>(firstPaint.payload.open);
	if (
		options.scripts?.some((script) => {
			if (serverStart && script.serverStart && script.src) {
				return false;
			}
			if (script.alwaysLoad) {
				return true;
			}
			const purpose =
				script.purpose ??
				(typeof script.category === 'string' ? script.category : undefined);
			return purpose ? openSet.has(`purpose:${purpose}`) : false;
		})
	) {
		return false;
	}
	return true;
};

/**
 * The boot data for a server render of SvelteKit's `InthProvider`.
 *
 * @internal
 */
export const planServerBoot = function planServerBoot(
	firstPaint: SerializedFirstPaint | undefined,
	options: ProviderOptionsInput
): ServerBoot {
	if (!firstPaint) {
		return { defer: false, html: '' };
	}
	const defer = canDeferSessionEngine(firstPaint, options);
	const boot: RootBoot = { f: firstPaint };
	if (defer) {
		boot.d = 1;
	}
	return {
		defer,
		html: bootMarkup(JSON.stringify(boot).replaceAll('<', '\\u003c')),
	};
};
