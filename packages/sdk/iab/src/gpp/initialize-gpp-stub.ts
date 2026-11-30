/**
 * GPP stub.
 *
 * Installs `__gpp` before the CMP loads, as the GPP CMP API requires: `ping`
 * and the event listener commands answer at once, section queries answer
 * `null`, and every other command waits in a queue for the CMP. Also adds
 * the `__gppLocator` frame and the `postMessage` handler that let scripts
 * in iframes reach `__gpp`.
 *
 * @packageDocumentation
 */

import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { StateScope } from '@inth/sdk-core/runtime/fsm';

import type {
	GPPApi,
	GPPCallback,
	GPPEventData,
	GPPPingData,
	GPPQueuedListener,
} from './gpp-api.model';
import { GPP_VERSION } from './gpp-sections.model';

const LOCATOR_NAME = '__gppLocator';

const stubPingData = function stubPingData(): GPPPingData {
	return {
		applicableSections: [-1],
		cmpDisplayStatus: 'hidden',
		cmpId: 0,
		cmpStatus: 'stub',
		gppString: '',
		gppVersion: GPP_VERSION,
		parsedSections: {},
		sectionList: [],
		signalStatus: 'not ready',
		supportedAPIs: [],
	};
};

/** Commands the stub answers with `null` instead of queueing. */
const SECTION_QUERIES = new Set(['hasSection', 'getSection', 'getField']);

/**
 * Creates a stub `__gpp`.
 *
 * @internal
 */
export const createGPPStub = function createGPPStub(): GPPApi {
	const queue: unknown[][] = [];
	const events: GPPQueuedListener[] = [];
	let lastId = 0;
	return function gppStub(
		...args: [
			command?: string,
			handler?: GPPCallback,
			parameter?: unknown,
			version?: string,
		]
	): unknown {
		const [command, handler, parameter] = args;
		if (args.length === 0) {
			return queue;
		}
		if (command === 'events') {
			return events;
		}
		if (command === 'ping') {
			handler?.(stubPingData(), true);
			return undefined;
		}
		if (command === 'addEventListener') {
			lastId += 1;
			const listener = handler as GPPCallback<GPPEventData> | undefined;
			if (listener) {
				events.push({ callback: listener, id: lastId, parameter });
				listener(
					{
						data: true,
						eventName: 'listenerRegistered',
						listenerId: lastId,
						pingData: stubPingData(),
					},
					true
				);
			}
			return undefined;
		}
		if (command === 'removeEventListener') {
			const index = events.findIndex((event) => event.id === Number(parameter));
			if (index !== -1) {
				events.splice(index, 1);
			}
			handler?.(index !== -1, true);
			return undefined;
		}
		if (command && SECTION_QUERIES.has(command)) {
			handler?.(null, true);
			return undefined;
		}
		queue.push(args);
		return undefined;
	};
};

interface GPPCallMessage {
	command: string;
	parameter?: unknown;
	version?: string;
	callId: string | number;
}

/** Reads a `__gppCall` request, sent as an object or as JSON. */
const readCall = function readCall(
	data: unknown
): { call: GPPCallMessage; json: boolean } | null {
	let message = data;
	let json = false;
	if (typeof data === 'string') {
		try {
			message = JSON.parse(data);
			json = true;
		} catch {
			return null;
		}
	}
	if (!message || typeof message !== 'object' || !('__gppCall' in message)) {
		return null;
	}
	const call = (message as { __gppCall: unknown }).__gppCall;
	if (
		!call ||
		typeof call !== 'object' ||
		typeof (call as GPPCallMessage).command !== 'string' ||
		(call as GPPCallMessage).callId === undefined
	) {
		return null;
	}
	return { call: call as GPPCallMessage, json };
};

/** Answers `__gppCall` messages from frames, in the form they arrived. */
const handlePostMessage = function handlePostMessage(
	event: MessageEvent
): void {
	if (typeof window === 'undefined' || !window.__gpp) {
		return;
	}
	const request = readCall(event.data);
	if (!request) {
		return;
	}
	const { call, json } = request;
	window.__gpp(
		call.command,
		(returnValue, success) => {
			const response = {
				__gppReturn: { callId: call.callId, returnValue, success },
			};
			const source = event.source as Window | null;
			if (source && typeof source.postMessage === 'function') {
				source.postMessage(json ? JSON.stringify(response) : response, '*');
			}
		},
		call.parameter,
		call.version
	);
};

const hasLocatorFrame = (): boolean =>
	typeof document !== 'undefined' &&
	document.querySelector(`iframe[name="${LOCATOR_NAME}"]`) !== null;

/**
 * Adds the locator frame, waiting for `<body>` when the stub runs in
 * `<head>`. It goes when the stub does.
 */
const addLocatorFrame = function addLocatorFrame(scope: StateScope): void {
	if (typeof document === 'undefined' || hasLocatorFrame()) {
		return;
	}
	if (!document.body) {
		scope.listen(document, 'DOMContentLoaded', () => addLocatorFrame(scope));
		return;
	}
	const frame = document.createElement('iframe');
	frame.name = LOCATOR_NAME;
	frame.style.display = 'none';
	frame.setAttribute('aria-hidden', 'true');
	frame.tabIndex = -1;
	document.body.appendChild(frame);
	scope.onExit(() => frame.remove());
};

/**
 * Whether the stub is installed. Every handle that serves `__gpp` holds it,
 * so it stays while one still does: `holders` counts them.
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
		const framesAnswered = Boolean(window.__gpp) || hasLocatorFrame();
		if (!window.__gpp) {
			const owned = createGPPStub();
			window.__gpp = owned;
			// Removed only while it is still this module's stub.
			scope.onExit(() => {
				if (window.__gpp === owned) {
					delete window.__gpp;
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
 * Installs the GPP stub, the `__gppLocator` frame and the frame message
 * handler. Call it as early as possible so vendors that load before the
 * CMP can queue calls. Does nothing on the server. Each call holds the
 * stub until a matching {@link destroyGPPStub}.
 *
 * When another script already installed `__gpp` or a `__gppLocator` frame,
 * that script answers frames: a spec stub forwards their calls to whatever
 * `__gpp` is current, so a second handler would answer each call twice.
 * Only the missing `__gpp` is added then.
 *
 * @example
 * ```ts
 * import { initializeGPPStub } from '@inth/sdk/iab/gpp';
 *
 * initializeGPPStub();
 * ```
 */
export const initializeGPPStub = function initializeGPPStub(): void {
	if (typeof window === 'undefined') {
		return;
	}
	holders += 1;
	stub.send({ type: 'install' });
};

/**
 * Lets go of one hold {@link initializeGPPStub} took. The last one removes
 * what it installed; `__gpp` only while it is still this module's stub.
 */
export const destroyGPPStub = function destroyGPPStub(): void {
	if (typeof window === 'undefined' || holders === 0) {
		return;
	}
	holders -= 1;
	if (holders === 0) {
		stub.send({ type: 'remove' });
	}
};
