/**
 * IAB TCF `__tcfapi` stub, following the TCF CMP API stub requirements: it
 * answers `ping`, queues every other call until the real CMP loads, and
 * serves `__tcfapiLocator` postMessage calls from child frames.
 *
 * @packageDocumentation
 */

import type { PingData, TCFApi, TCFApiCallback } from '@inth/sdk-core';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { StateScope } from '@inth/sdk-core/runtime/fsm';

import { CMP_VERSION_NUMBER, createPingData } from './cmp-defaults.model';

const LOCATOR_NAME = '__tcfapiLocator';

/**
 * The stub's ping answer. It has no CMP ID or vendor list yet, and reports
 * the default CMP version.
 */
const createStubPingData = (): PingData =>
	createPingData({
		cmpId: 0,
		cmpStatus: 'stub',
		cmpVersion: CMP_VERSION_NUMBER,
		displayStatus: 'hidden',
		gdprApplies: undefined,
		gvlVersion: 0,
		// TCF 2.4 still uses policy version 5
		tcfPolicyVersion: 5,
	});

const createStubApi = function createStubApi(): TCFApi {
	const queue: Parameters<TCFApi>[] = [];

	const stub = ((
		command: string,
		apiVersion: number,
		handler: TCFApiCallback<unknown>,
		parameter?: unknown
	) => {
		if (command === 'ping') {
			(handler as TCFApiCallback<PingData>)(createStubPingData(), true);
		} else {
			queue.push([
				command,
				apiVersion,
				handler,
				parameter,
			] as Parameters<TCFApi>);
		}
	}) as TCFApi;

	stub.queue = queue;

	return stub;
};

const hasLocatorFrame = (): boolean =>
	typeof document !== 'undefined' &&
	document.querySelector(`iframe[name="${LOCATOR_NAME}"]`) !== null;

/**
 * Child frames, such as ad iframes, find the CMP by looking for an iframe
 * named `__tcfapiLocator` in their parent frames. Added to `<body>`, waiting
 * for it when the stub runs in `<head>`; removed when the stub goes.
 */
const addLocatorFrame = function addLocatorFrame(scope: StateScope): void {
	if (typeof document === 'undefined' || hasLocatorFrame()) {
		return;
	}
	if (!document.body) {
		scope.listen(document, 'DOMContentLoaded', () => addLocatorFrame(scope));
		return;
	}
	const iframe = document.createElement('iframe');
	iframe.name = LOCATOR_NAME;
	iframe.style.display = 'none';
	iframe.setAttribute('aria-hidden', 'true');
	iframe.tabIndex = -1;
	document.body.appendChild(iframe);
	scope.onExit(() => iframe.remove());
};

const handlePostMessage = function handlePostMessage(
	event: MessageEvent
): void {
	if (typeof window === 'undefined' || !window.__tcfapi) {
		return;
	}

	const { data } = event;

	if (!data || typeof data !== 'object' || !('__tcfapiCall' in data)) {
		return;
	}

	const call = data.__tcfapiCall as {
		command: string;
		version: number;
		callId: string;
		parameter?: unknown;
	};

	if (!call || !call.command || !call.callId) {
		return;
	}

	(
		window.__tcfapi as (
			command: string,
			version: number,
			handler: TCFApiCallback<unknown>,
			parameter?: unknown
		) => void
	)(
		call.command,
		call.version,
		(returnValue: unknown, success: boolean) => {
			const response = {
				__tcfapiReturn: {
					callId: call.callId,
					returnValue,
					success,
				},
			};

			if (event.source && typeof event.source.postMessage === 'function') {
				(event.source as Window).postMessage(response, '*');
			}
		},
		call.parameter
	);
};

/**
 * Whether the stub is installed. Every handle that serves `__tcfapi` holds
 * it, so it stays while one still does: `holders` counts them.
 */
const stubMachine = createFSM<
	Record<string, never>,
	{ type: 'install' } | { type: 'remove' },
	Record<'installed' | 'off', unknown>
>({
	context: {},
	initial: 'off',
	states: {
		installed: { on: { remove: { target: 'off' } } },
		off: { on: { install: { target: 'installed' } } },
	},
});

let holders = 0;

const stub = runFSM(stubMachine, {
	installed: (_snapshot, scope) => {
		// Another script's `__tcfapi` or locator answers frames already: a
		// spec stub forwards their calls to whatever `__tcfapi` is current,
		// so a second handler would answer each call twice.
		const framesAnswered = Boolean(window.__tcfapi) || hasLocatorFrame();
		if (!window.__tcfapi) {
			const owned = createStubApi();
			window.__tcfapi = owned;
			// Remove only our unfulfilled stub; a real CMP may have replaced it.
			scope.onExit(() => {
				if (window.__tcfapi === owned) {
					delete window.__tcfapi;
				}
			});
		}
		if (framesAnswered) {
			return;
		}
		window.addEventListener('message', handlePostMessage);
		scope.onExit(() =>
			window.removeEventListener('message', handlePostMessage)
		);
		addLocatorFrame(scope);
	},
});

/**
 * Installs a `__tcfapi` stub that queues calls, the `__tcfapiLocator`
 * iframe, and the postMessage handler for calls from child frames. Call it
 * as early as possible, so `__tcfapi` exists before any vendor script runs.
 * A `__tcfapi` already on the page is left in place, and answers frames
 * itself. `createIAB` calls it on mount, and the real CMP API replays the
 * queue once the vendor list loads.
 *
 * Each call holds the stub until a matching {@link destroyIABStub}.
 *
 * @public
 */
export const initializeIABStub = function initializeIABStub(): void {
	if (typeof window === 'undefined') {
		return;
	}
	holders += 1;
	stub.send({ type: 'install' });
};

/** @public */
export const getStubQueue = function getStubQueue(): Parameters<TCFApi>[] {
	if (typeof window === 'undefined' || !window.__tcfapi) {
		return [];
	}

	return window.__tcfapi.queue ?? [];
};

/** @public */
export const clearStubQueue = function clearStubQueue(): void {
	if (typeof window !== 'undefined' && window.__tcfapi?.queue) {
		window.__tcfapi.queue = [];
	}
};

/**
 * Lets go of one hold {@link initializeIABStub} took. The last one removes
 * the stub's message handler and locator iframe, and `__tcfapi` while it
 * is still this module's stub.
 *
 * @public
 */
export const destroyIABStub = function destroyIABStub(): void {
	if (typeof window === 'undefined' || holders === 0) {
		return;
	}
	holders -= 1;
	if (holders === 0) {
		stub.send({ type: 'remove' });
	}
};
