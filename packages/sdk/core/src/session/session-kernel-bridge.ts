/**
 * Internal bridge letting optional modules (such as `@inth/sdk/iab` and
 * `@inth/sdk/iab/gpp`, including separate script-tag IIFE bundles like
 * `inth.gpp.js`) access the live `ConsentSession` behind a contract-2
 * `ConsentKernel` without coupling core to those modules.
 */

import type { ConsentKernel } from '../consent-kernel.model';
import type { ConsentSession } from './session';

interface SessionKernelEntry {
	getSession: () => ConsentSession | null;
	listeners: Set<(session: ConsentSession) => void>;
}

/** Shared across separately bundled IIFEs (e.g. `inth.iab.js` + `inth.gpp.js`). */
const BRIDGE_SYMBOL = Symbol.for('inth.sessionKernelBridge');

const readEntry = (kernel: ConsentKernel): SessionKernelEntry | undefined =>
	(kernel as unknown as Record<symbol, SessionKernelEntry | undefined>)[
		BRIDGE_SYMBOL
	];

/**
 * Registers a contract-2 kernel so modules can locate its session once
 * `init()` creates it.
 *
 * @internal
 */
export const registerSessionKernel = function registerSessionKernel(
	kernel: ConsentKernel,
	getSession: () => ConsentSession | null
): (session: ConsentSession) => void {
	const entry: SessionKernelEntry = { getSession, listeners: new Set() };
	Object.defineProperty(kernel, BRIDGE_SYMBOL, {
		configurable: false,
		enumerable: false,
		value: entry,
		writable: false,
	});
	return (session) => {
		for (const listener of [...entry.listeners]) {
			listener(session);
		}
	};
};

/**
 * Returns the live `ConsentSession` backing `kernel`, or `null` for a
 * contract-1 kernel or a contract-2 kernel whose `init()` has not started yet.
 */
export const getKernelSession = function getKernelSession(
	kernel: ConsentKernel
): ConsentSession | null {
	return readEntry(kernel)?.getSession() ?? null;
};

/**
 * Runs `listener` with the live `ConsentSession` of a contract-2 kernel as
 * soon as it exists (immediately if already created). Returns an unsubscribe
 * function. Does nothing for contract-1 kernels.
 */
export const onKernelSession = function onKernelSession(
	kernel: ConsentKernel,
	listener: (session: ConsentSession) => void
): () => void {
	const entry = readEntry(kernel);
	if (!entry) {
		return () => undefined;
	}
	const existing = entry.getSession();
	if (existing !== null) {
		listener(existing);
		return () => undefined;
	}
	entry.listeners.add(listener);
	return () => {
		entry.listeners.delete(listener);
	};
};
