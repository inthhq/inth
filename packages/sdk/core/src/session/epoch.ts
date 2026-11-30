/**
 * The clear generation without Web Locks (impl/sdk.md §3.7 rule 6): one
 * IndexedDB object store, because only IndexedDB serialises a read and a
 * write across tabs (localStorage has no compare-and-set). Every access is
 * one read-write transaction on that store, so a clear and a sender's
 * dispatch never interleave: a sender that reads the generation starts its
 * request before the transaction ends, and a clear that commits first is
 * seen by every dispatch after it.
 */

export const EPOCH_STORE = 'inth-epoch';
export const TEST_EPOCH_STORE = 'inth-test-epoch';

const EPOCH_KEY = 'clearGen';

export interface EpochStore {
	/** The stored generation. */
	read: () => Promise<number>;
	/**
	 * Takes the next generation above the stored one (and above `floor`,
	 * a generation storage already showed) and resolves with it once that
	 * transaction committed.
	 */
	advance: (floor: number) => Promise<number>;
	/**
	 * Runs `during` with the stored generation inside the transaction that
	 * read it, so whatever it starts begins before another tab's clear can
	 * commit. Resolves with its value.
	 */
	dispatch: <T>(during: (gen: number) => T) => Promise<T>;
}

export const defaultIndexedDB = (): IDBFactory | null => {
	try {
		return (globalThis as { indexedDB?: IDBFactory }).indexedDB ?? null;
	} catch {
		return null;
	}
};

const failure = (error: unknown): Error =>
	error instanceof Error ? error : new Error('epoch-failed');

export const createEpochStore = function createEpochStore(
	factory: IDBFactory,
	name: string
): EpochStore {
	let opening: Promise<IDBDatabase> | null = null;
	const open = (): Promise<IDBDatabase> => {
		opening ??= new Promise<IDBDatabase>((resolve, reject) => {
			const request = factory.open(name, 1);
			request.onupgradeneeded = () => {
				if (!request.result.objectStoreNames.contains(name)) {
					request.result.createObjectStore(name);
				}
			};
			request.onsuccess = () => {
				const db = request.result;
				// Another page upgrading the database: this connection gives way and the next access reopens.
				db.onversionchange = () => {
					db.close();
					opening = null;
				};
				resolve(db);
			};
			request.onerror = () => {
				opening = null;
				reject(failure(request.error));
			};
			// Another page's connection that does not close: this page gives up the open, and the next access tries again.
			request.onblocked = () => {
				opening = null;
				reject(new Error('epoch-failed'));
			};
		});
		return opening;
	};
	/**
	 * One read-write transaction: reads the generation, runs `body`. With
	 * `started`, a transaction that fails after `body` ran still resolves
	 * (what `body` began has begun); otherwise only a commit resolves.
	 */
	const run = async <T>(
		body: (store: IDBObjectStore, gen: number) => T,
		started: boolean
	): Promise<T> => {
		const db = await open();
		return new Promise<T>((resolve, reject) => {
			let tx: IDBTransaction;
			try {
				tx = db.transaction(name, 'readwrite');
			} catch (error) {
				opening = null;
				reject(failure(error));
				return;
			}
			let ran = false;
			let value: T;
			const store = tx.objectStore(name);
			const get = store.get(EPOCH_KEY);
			get.onsuccess = () => {
				const gen = typeof get.result === 'number' ? get.result : 0;
				try {
					value = body(store, gen);
					ran = true;
				} catch (error) {
					tx.abort();
					reject(failure(error));
				}
			};
			tx.oncomplete = () => resolve(value);
			const failed = () => {
				if (ran && started) {
					resolve(value);
				} else {
					reject(failure(tx.error));
				}
			};
			tx.onabort = failed;
			tx.onerror = failed;
		});
	};
	return {
		advance: (floor) =>
			run((store, gen) => {
				const next = Math.max(gen, floor) + 1;
				store.put(next, EPOCH_KEY);
				return next;
			}, false),
		dispatch: (during) => run((_store, gen) => during(gen), true),
		read: () => run((_store, gen) => gen, false),
	};
};
