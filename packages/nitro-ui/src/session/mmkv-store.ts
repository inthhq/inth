/**
 * Synchronous `nitro-mmkv` storage adapter for contract-2 consent sessions.
 *
 * NitroUI apps persist local data with `MMKV` from `nitro-mmkv`. Because MMKV
 * reads synchronously on iOS and Android, this adapter needs no async hydration
 * step and gives `createNativeConsentSession` durable local storage immediately
 * on the first frame.
 *
 * @example
 * ```ts
 * import { MMKV } from 'nitro-mmkv';
 * import {
 *     createMmkvSessionStore,
 *     createNativeConsentSession,
 * } from '@inth/nitro-ui/session';
 *
 * const storage = createMmkvSessionStore(new MMKV({ id: 'inth-consent' }));
 * const session = createNativeConsentSession({
 *     backendURL: 'https://your-project.inth.app',
 *     storage,
 * });
 * ```
 */

import type { SessionKeyValueStore } from './hydrated-store';

/** The subset of `nitro-mmkv`'s `MMKV` surface this adapter reads and writes. */
export interface MmkvLike {
	readonly getString: (key: string) => string | undefined;
	readonly set: (key: string, value: string) => void;
	readonly remove: (key: string) => boolean;
}

/**
 * Wrap a `nitro-mmkv` `MMKV` instance as a {@link SessionKeyValueStore}.
 *
 * @param mmkv - An `MMKV` instance (for example `new MMKV({ id: 'inth-consent' })`).
 * @param prefix - Optional key prefix to namespace consent records inside a shared store.
 * @returns A synchronous {@link SessionKeyValueStore} backed by MMKV.
 */
export const createMmkvSessionStore = function createMmkvSessionStore(
	mmkv: MmkvLike,
	prefix = ''
): SessionKeyValueStore {
	const keyOf = (key: string): string => `${prefix}${key}`;

	return {
		getItem(key: string): string | null {
			const value = mmkv.getString(keyOf(key));
			return value === undefined ? null : value;
		},
		removeItem(key: string): void {
			mmkv.remove(keyOf(key));
		},
		setItem(key: string, value: string): void {
			mmkv.set(keyOf(key), value);
		},
	};
};
