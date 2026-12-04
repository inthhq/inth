/**
 * Internal bridge letting optional modules (such as `@inth/sdk/iab` and
 * `@inth/sdk/iab/gpp`, including separate script-tag IIFE bundles like
 * `inth.gpp.js`) access the live `ConsentSession` behind a contract-2
 * `ConsentKernel` without coupling core to those modules.
 */

import type { ConsentKernel } from '../consent-kernel.model';
import type { ConsentSession } from './session';

interface SessionKernelEntry {
	commitDeferredTap?: (
		action: 'accept' | 'reject',
		actionAt?: number
	) => boolean;
	getSession: () => ConsentSession | null;
	listeners: Set<(session: ConsentSession) => void>;
	wakeSession?: () => Promise<ConsentSession | null>;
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
	getSession: () => ConsentSession | null,
	wakeSession?: () => Promise<ConsentSession | null>,
	commitDeferredTap?: (
		action: 'accept' | 'reject',
		actionAt?: number
	) => boolean
): (session: ConsentSession) => void {
	const entry: SessionKernelEntry = {
		commitDeferredTap,
		getSession,
		listeners: new Set(),
		wakeSession,
	};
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
 * Synchronously applies a first-layer `accept` or `reject` tap on a kernel
 * whose live `ConsentSession` is deferred on clean SSR first paint, then wakes
 * the live session in the background to persist the record and outbox command.
 *
 * @internal
 */
export const commitDeferredFirstPaintTap = function commitDeferredFirstPaintTap(
	kernel: ConsentKernel,
	action: 'accept' | 'reject',
	actionAt?: number
): boolean {
	return readEntry(kernel)?.commitDeferredTap?.(action, actionAt) ?? false;
};

/**
 * Ensures the live `ConsentSession` backing a contract-2 kernel has loaded
 * and started (waking a kernel that deferred session creation on a clean
 * SSR first paint). Returns `null` for non-contract-2 or disposed kernels.
 *
 * A session the kernel is still waking already exists before it started:
 * this settles once it started and recorded the tap a first paint kept
 * (`commitDeferredFirstPaintTap`).
 *
 * @internal
 */
export const wakeKernelSession = function wakeKernelSession(
	kernel: ConsentKernel
): Promise<ConsentSession | null> {
	const entry = readEntry(kernel);
	if (!entry) {
		return Promise.resolve(null);
	}
	return entry.wakeSession
		? entry.wakeSession()
		: Promise.resolve(entry.getSession());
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
