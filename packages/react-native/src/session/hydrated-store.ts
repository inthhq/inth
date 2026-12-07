/**
 * A synchronous store over an asynchronous one.
 *
 * The session reads and writes its record, outbox and receipts synchronously,
 * as it does `localStorage`. React Native storage (AsyncStorage, SQLite,
 * secure storage) is asynchronous, so this loads the session's keys once,
 * serves reads from memory and writes through in the background, in order
 * per key. A synchronous store (MMKV) can be passed to the session directly.
 */

/** The synchronous store the session reads (the `localStorage` subset). */
export interface SessionKeyValueStore {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
	removeItem: (key: string) => void;
	readonly length?: number;
	key?: (index: number) => string | null;
}

/** An asynchronous store such as `@react-native-async-storage/async-storage`. */
export interface AsyncKeyValueStore {
	getItem: (key: string) => Promise<string | null>;
	setItem: (key: string, value: string) => Promise<void>;
	removeItem: (key: string) => Promise<void>;
	getAllKeys: () => Promise<readonly string[]>;
}

/** Options for {@link createHydratedSessionStore}. */
export interface HydratedStoreOptions {
	/** Keys to load and keep; default the session's own (`inth-`). */
	readonly prefix?: string;
	/** Called when a background write fails; the value stays in memory. */
	readonly onError?: (error: unknown, key: string) => void;
}

/** The store, with a way to wait for the writes still in flight. */
export interface HydratedSessionStore extends SessionKeyValueStore {
	/** Resolves once every write made so far has reached the backing store. */
	readonly flushed: () => Promise<void>;
}

/**
 * Load the session's keys from `store` and serve them synchronously.
 *
 * @example
 * ```ts
 * import AsyncStorage from '@react-native-async-storage/async-storage';
 *
 * const storage = await createHydratedSessionStore(AsyncStorage);
 * const session = createNativeConsentSession({ backendURL, storage });
 * ```
 *
 * @param store - The asynchronous store to back it.
 * @param options - Key prefix and write-error handler.
 * @returns The synchronous store, once loaded.
 */
export const createHydratedSessionStore =
	async function createHydratedSessionStore(
		store: AsyncKeyValueStore,
		options: HydratedStoreOptions = {}
	): Promise<HydratedSessionStore> {
		const prefix = options.prefix ?? 'inth-';
		const keys = (await store.getAllKeys()).filter((key) =>
			key.startsWith(prefix)
		);
		const values = new Map<string, string>();
		await Promise.all(
			keys.map(async (key) => {
				const value = await store.getItem(key);
				if (value !== null) {
					values.set(key, value);
				}
			})
		);
		const writes = new Map<string, Promise<void>>();
		const write = (key: string, run: () => Promise<void>): void => {
			const previous = writes.get(key) ?? Promise.resolve();
			const next = (async () => {
				await previous;
				try {
					await run();
				} catch (failure) {
					options.onError?.(failure, key);
				}
			})();
			writes.set(key, next);
			void (async () => {
				await next;
				if (writes.get(key) === next) {
					writes.delete(key);
				}
			})();
		};
		return {
			flushed: async () => {
				await Promise.all([...writes.values()]);
			},
			getItem: (key) => values.get(key) ?? null,
			key: (index) => [...values.keys()][index] ?? null,
			get length() {
				return values.size;
			},
			removeItem(key) {
				values.delete(key);
				write(key, () => store.removeItem(key));
			},
			setItem(key, value) {
				values.set(key, value);
				write(key, () => store.setItem(key, value));
			},
		};
	};

/**
 * A store that lives in memory only, for tests and for a session whose acts
 * may be lost with the process.
 *
 * @returns The store.
 */
export const createMemorySessionStore =
	function createMemorySessionStore(): SessionKeyValueStore {
		const values = new Map<string, string>();
		return {
			getItem: (key) => values.get(key) ?? null,
			key: (index) => [...values.keys()][index] ?? null,
			get length() {
				return values.size;
			},
			removeItem(key) {
				values.delete(key);
			},
			setItem(key, value) {
				values.set(key, value);
			},
		};
	};
