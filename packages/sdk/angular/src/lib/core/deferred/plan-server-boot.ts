/**
 * Server side of the deferred engine: decides whether the browser may hydrate
 * from the server's policies first paint and defer loading the session engine
 * chunk until after the page's priority images.
 *
 * @packageDocumentation
 * @internal
 */

import {
	isPlainScript,
	isRunnableNow,
} from '@inth/sdk/surface-actions/plain-scripts';

import type { InthResolvedOptions } from '../inth-options';
import { isIABConfigured } from '../lazy-create-iab';
import { firstPaintToSnapshot } from '../session-first-paint';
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
	if (
		boot.nextChangeAt !== null &&
		Date.parse(boot.nextChangeAt) - now < DEADLINE_MARGIN_MS
	) {
		return false;
	}
	if (boot.firstLayer === 'none') {
		const snapshot = firstPaintToSnapshot(boot, {
			consentCategories: options.consentCategories,
			overrides: options.overrides,
		});
		const serverStart = options.scriptLoader?.serverStart !== false;
		return !options.scripts?.some(
			(script) =>
				isRunnableNow(script, {
					effectivePermissions: snapshot.effectivePermissions,
				}) &&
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
