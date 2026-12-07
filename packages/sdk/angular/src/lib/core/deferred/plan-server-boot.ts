/**
 * Server side of the deferred engine: decides whether the browser may hydrate
 * from the server's policies first paint and defer loading the session engine
 * chunk until after the page's priority images.
 *
 * @packageDocumentation
 * @internal
 */

import {
	firstPaintGateView,
	isFirstPaintRemoteScriptOpen,
	isFirstPaintScriptOpen,
} from '@inth/sdk/session';
import { isPlainScript } from '@inth/sdk/surface-actions/plain-scripts';

import type { InthResolvedOptions } from '../inth-options';
import { isIABConfigured } from '../lazy-create-iab';
import { bootToFirstPaintPayload } from '../session-first-paint';
import type { SessionFirstPaintBoot } from '../session-first-paint';
import type { ConsentBoot } from './consent-boot.model';

const DEADLINE_MARGIN_MS = 60_000;

/**
 * Whether the browser may render from `boot` and load the session engine
 * chunk after priority images.
 *
 * @internal
 */
export const canDeferEngine = function canDeferEngine(
	boot: SessionFirstPaintBoot,
	options: InthResolvedOptions,
	now: number = Date.now()
): boolean {
	if (
		options.enabled === false ||
		options.persistence === false ||
		options.consentSource !== undefined ||
		options.networkBlocker ||
		options.clearOnRevocation ||
		options.gpp ||
		options.experiment ||
		isIABConfigured(options.iab)
	) {
		return false;
	}
	// Only the engine's loader runs the scripts the Inth server lists, but
	// one that may not run yet waits for the choice, which loads the engine.
	if (
		options.remoteScripts === true &&
		isFirstPaintRemoteScriptOpen(bootToFirstPaintPayload(boot))
	) {
		return false;
	}
	if (
		boot.nextChangeAt !== null &&
		Date.parse(boot.nextChangeAt) - now < DEADLINE_MARGIN_MS
	) {
		return false;
	}
	if (boot.firstLayer === 'none' && options.scripts?.length) {
		const view = firstPaintGateView(bootToFirstPaintPayload(boot));
		const serverStart = options.scriptLoader?.serverStart !== false;
		return !options.scripts.some(
			(script) =>
				isFirstPaintScriptOpen(script, view) &&
				!isPlainScript(script) &&
				!(serverStart && script.serverStart && script.src)
		);
	}
	return true;
};

/**
 * Builds the `TransferState` boot payload from a server-resolved first paint.
 *
 * @internal
 */
export const planServerBoot = function planServerBoot(
	firstPaint: SessionFirstPaintBoot,
	options: InthResolvedOptions
): ConsentBoot {
	const boot: ConsentBoot = { fp: firstPaint };
	if (canDeferEngine(firstPaint, options)) {
		boot.d = 1;
	}
	if (options.experiment) {
		boot.x = options.experiment;
	}
	return boot;
};
