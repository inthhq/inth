/**
 * Work that belongs to one consent client and ends when it is disposed.
 *
 * The presenter mirror and other per-client state attach native listeners on
 * the client's behalf. They register here, so `dispose()` (and
 * `resetConsentClient()`, which calls it) releases them, and neither the
 * native nor the web client has to import what registered.
 */

import type { ConsentClient } from './create-consent-client';

const hooks = new WeakMap<ConsentClient, Set<() => void>>();

/**
 * Run `release` when `client` is disposed.
 *
 * @param client - The client the work belongs to.
 * @param release - What to undo.
 * @returns A function that drops the hook without running it.
 */
export const onClientDispose = function onClientDispose(
	client: ConsentClient,
	release: () => void
): () => void {
	let set = hooks.get(client);
	if (set === undefined) {
		set = new Set();
		hooks.set(client, set);
	}
	set.add(release);
	const own = set;
	return () => {
		own.delete(release);
	};
};

/**
 * Run and forget every hook registered for `client`.
 *
 * @param client - The client being disposed.
 */
export const runClientDisposeHooks = function runClientDisposeHooks(
	client: ConsentClient
): void {
	const set = hooks.get(client);
	hooks.delete(client);
	for (const release of set ?? []) {
		release();
	}
};
