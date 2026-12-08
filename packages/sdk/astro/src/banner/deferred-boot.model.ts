/**
 * Server side of the first-load shell (`../browser/start-deferred-client`):
 * whether the browser may load the consent engine after the page for this
 * visitor, and the session first-paint boot data block the shell reads.
 *
 * @internal
 */

import { isIABConfigured } from '@inth/sdk/runtime';
import type { FirstPaintPayload } from '@inth/sdk/server';
import { isFirstPaintRemoteScriptOpen } from '@inth/sdk/session';

import type { InthLocals, InthResolvedOptions } from '../inth-options.model';
import { hasImmediateScript } from './immediate-script.model';

type DeferOptions = Pick<
	InthResolvedOptions,
	'experiment' | 'gpp' | 'iab' | 'networkBlocker' | 'remoteScripts' | 'scripts'
>;

/**
 * Whether the browser may defer loading the consent engine until after first
 * paint: the server resolved a first-paint banner, no optional gate is open
 * yet, and no option requires immediate engine boot (IAB, experiment, GPP,
 * network blocker, configured scripts, or a script the Inth server lists
 * that runs at first paint).
 *
 * @internal
 */
export const canDeferEngine = function canDeferEngine(
	firstPaint: FirstPaintPayload | null | undefined,
	options: DeferOptions
): boolean {
	if (!firstPaint || firstPaint.firstLayer === 'none') {
		return false;
	}
	if (isIABConfigured(options.iab)) {
		return false;
	}
	if (options.experiment || options.gpp) {
		return false;
	}
	if (options.networkBlocker && options.networkBlocker.enabled !== false) {
		return false;
	}
	if (hasImmediateScript(options.scripts, firstPaint)) {
		return false;
	}
	// Only the engine's loader runs the scripts the Inth server lists, but
	// one that may not run yet waits for the choice, which loads the engine.
	if (
		options.remoteScripts === true &&
		isFirstPaintRemoteScriptOpen(firstPaint)
	) {
		return false;
	}
	// If any non-necessary gate is already open, load the engine immediately so
	// gated tags/iframes activate without waiting.
	const hasOptionalOpen = firstPaint.open.some(
		(key) => key !== 'purpose:necessary' && key !== 'necessary'
	);
	return !hasOptionalOpen;
};

/**
 * The boot data block's text: the session first-paint summary and whether the
 * engine may wait.
 *
 * @internal
 */
export const buildConsentBootJSON = function buildConsentBootJSON(
	firstPaint: FirstPaintPayload | null,
	defer: boolean,
	extra: {
		isIAB?: boolean;
		staticBanner?: boolean;
		territory?: string | null;
	} = {}
): string {
	const payload: {
		d: boolean;
		fp: FirstPaintPayload | null;
		iab?: true;
		sb?: true;
		t?: string;
	} = { d: defer, fp: firstPaint };
	if (extra.isIAB) {
		payload.iab = true;
	}
	if (extra.staticBanner) {
		payload.sb = true;
	}
	if (extra.territory) {
		payload.t = extra.territory;
	}
	return JSON.stringify(payload).replace(/</gu, '\\u003c');
};

/** The config block already carries the `/init` answer for the session. */
const withoutInit = function withoutInit(
	payload: FirstPaintPayload | undefined
): FirstPaintPayload | null {
	if (!payload) {
		return null;
	}
	const { init: _init, ...rest } = payload;
	return rest;
};

/**
 * The boot data block for a request, rendered beside the config on every
 * page so the page script has a client to offer before the engine loads.
 *
 * @internal
 */
export const buildLocalsBootJSON = function buildLocalsBootJSON(
	locals: Pick<
		InthLocals,
		| 'config'
		| 'isIAB'
		| 'options'
		| 'prerendered'
		| 'shouldShowBanner'
		| 'staticBanner'
	>
): string {
	if (locals.prerendered && locals.staticBanner) {
		const deferStatic =
			!locals.isIAB &&
			canDeferEngine(locals.staticBanner.firstPaintPayload, locals.options);
		return buildConsentBootJSON(null, deferStatic, {
			isIAB: locals.isIAB,
			staticBanner: deferStatic,
		});
	}
	const firstPaint = withoutInit(locals.config.initialFirstPaint);
	const defer =
		!locals.prerendered &&
		!locals.isIAB &&
		locals.shouldShowBanner &&
		canDeferEngine(firstPaint, locals.options);
	return buildConsentBootJSON(firstPaint, defer, {
		isIAB: locals.isIAB,
		territory: locals.config.territory,
	});
};
