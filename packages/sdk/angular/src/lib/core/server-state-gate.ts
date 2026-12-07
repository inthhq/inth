import { InjectionToken, makeStateKey } from '@angular/core';

import type { SessionFirstPaintBoot } from './session-first-paint';

/**
 * The `TransferState` key the visitor's server-resolved policies first paint
 * travels under, from the server render to the browser.
 *
 * `provideInthServer()` from `@inth/angular/ssr` sets it before the server
 * renders. {@link ConsentManager} and {@link ConsentSession} read it on both
 * sides so the first HTML carries the resolved surface and hydration matches
 * with zero banner flash.
 *
 * @internal
 */
export const SERVER_STATE_KEY = makeStateKey<SessionFirstPaintBoot>('inth');

/**
 * Opens once `provideInthServer()` has set {@link SERVER_STATE_KEY} for
 * the request, or found it has nothing to set.
 *
 * @internal
 */
export class ServerStateGate {
	/** Resolves once the gate opens. */
	readonly ready: Promise<void>;
	readonly open: () => void;

	constructor() {
		let open: () => void = () => undefined;
		this.ready = new Promise<void>((resolve) => {
			open = resolve;
		});
		this.open = open;
	}
}

/**
 * The request's {@link ServerStateGate}, provided by `provideInthServer()`.
 *
 * @internal
 */
export const SERVER_STATE_GATE = new InjectionToken<ServerStateGate>(
	'INTH_SERVER_STATE_GATE'
);
