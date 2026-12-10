/**
 * The browser build of `@inth/tanstack-start/server`, selected by the
 * `browser` export condition. Keep export names in step with `server.ts`.
 *
 * @internal
 */
import type {
	ConsentState,
	createConsentStateHandler as createConsentStateHandlerOnServer,
	firstPaintForRequest as firstPaintForRequestOnServer,
	firstPaintHas as firstPaintHasOnServer,
	firstPaintPayload as firstPaintPayloadOnServer,
	readCookie as readCookieOnServer,
	readVerifiedState as readVerifiedStateOnServer,
	resolveConsent as resolveConsentOnServer,
	resolveFirstPaint as resolveFirstPaintOnServer,
} from './server';

export type { ConsentConfig } from './config';
export { consentLoaderOptions } from './consent-loader-options';

const serverOnly = function serverOnly(name: string): Error {
	return new Error(
		`inth: ${name}() from @inth/tanstack-start/server reads the request and runs on the server only. Call it inside a server function (createServerFn), a server route or request middleware.`
	);
};

/** Server only; rejects in the browser. */
export const resolveConsent: typeof resolveConsentOnServer =
	function resolveConsent(): Promise<ConsentState> {
		return Promise.reject(serverOnly('resolveConsent'));
	};

/** Server only; the handler it returns rejects in the browser. */
export const createConsentStateHandler: typeof createConsentStateHandlerOnServer =
	function createConsentStateHandler() {
		return resolveConsent;
	};

/** Server only; rejects in the browser. */
export const firstPaintForRequest: typeof firstPaintForRequestOnServer =
	function firstPaintForRequest() {
		return Promise.reject(serverOnly('firstPaintForRequest'));
	};

/** Server only; throws in the browser. */
export const firstPaintHas: typeof firstPaintHasOnServer =
	function firstPaintHas() {
		throw serverOnly('firstPaintHas');
	};

/** Server only; throws in the browser. */
export const firstPaintPayload: typeof firstPaintPayloadOnServer =
	function firstPaintPayload() {
		throw serverOnly('firstPaintPayload');
	};

/** Server only; throws in the browser. */
export const readCookie: typeof readCookieOnServer = function readCookie() {
	throw serverOnly('readCookie');
};

/** Server only; rejects in the browser. */
export const readVerifiedState: typeof readVerifiedStateOnServer =
	function readVerifiedState() {
		return Promise.reject(serverOnly('readVerifiedState'));
	};

/** Server only; rejects in the browser. */
export const resolveFirstPaint: typeof resolveFirstPaintOnServer =
	function resolveFirstPaint() {
		return Promise.reject(serverOnly('resolveFirstPaint'));
	};
