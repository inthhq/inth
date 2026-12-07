/**
 * Whether the opt-out confirmation is open, per consent client, and which
 * mounted `OptOutConfirmation` draws it. Web's `openOptOutConfirmation` and
 * its host claim in `@inth/sdk/surface-actions`: `useOptOut()` opens it on
 * either path, the native core's or the contract-2 session's, and only the
 * most recently mounted host draws it, so `ConsentBanner` and an app's own
 * `OptOutConfirmation` never both show.
 */

import type { ConsentClient } from '../native/create-consent-client';

interface Entry {
	open: boolean;
	readonly hosts: symbol[];
	readonly listeners: Set<() => void>;
}

const entries = new WeakMap<ConsentClient, Entry>();

const entryFor = (client: ConsentClient): Entry => {
	let entry = entries.get(client);
	if (entry === undefined) {
		entry = { hosts: [], listeners: new Set(), open: false };
		entries.set(client, entry);
	}
	return entry;
};

const notify = (entry: Entry) => {
	for (const listener of [...entry.listeners]) {
		listener();
	}
};

/**
 * Open or close the confirmation.
 *
 * @param client - The consent client it belongs to.
 * @param open - Whether it shows.
 */
export const setOptOutConfirmation = function setOptOutConfirmation(
	client: ConsentClient,
	open: boolean
): void {
	const entry = entryFor(client);
	if (entry.open !== open) {
		entry.open = open;
		notify(entry);
	}
};

/** Whether the confirmation is open. */
export const isOptOutConfirmationOpen = (client: ConsentClient): boolean =>
	entries.get(client)?.open ?? false;

/**
 * Claim a host slot; the last claim draws until it is released.
 *
 * @returns Release the claim.
 */
export const claimOptOutConfirmationHost = function claimOptOutConfirmationHost(
	client: ConsentClient,
	token: symbol
): () => void {
	const entry = entryFor(client);
	entry.hosts.push(token);
	notify(entry);
	return () => {
		const index = entry.hosts.lastIndexOf(token);
		if (index !== -1) {
			entry.hosts.splice(index, 1);
			notify(entry);
		}
	};
};

/** Whether `token` is the host that draws the confirmation now. */
export const isActiveOptOutConfirmationHost = (
	client: ConsentClient,
	token: symbol
): boolean => {
	const hosts = entries.get(client)?.hosts ?? [];
	return hosts.at(-1) === token;
};

/**
 * Listen for the confirmation opening or closing, or its host changing.
 *
 * @returns Stop listening.
 */
export const subscribeOptOutConfirmation = function subscribeOptOutConfirmation(
	client: ConsentClient,
	listener: () => void
): () => void {
	const entry = entryFor(client);
	entry.listeners.add(listener);
	return () => {
		entry.listeners.delete(listener);
	};
};
