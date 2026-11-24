/**
 * Locks for the one JavaScript runtime an app has.
 *
 * The session serialises every read-modify-write of its outbox and record
 * through a lock manager (impl/sdk.md §3.7 rule 6). A browser has
 * `navigator.locks` because several tabs share storage; an app has one
 * runtime, so a FIFO queue per lock name gives the same guarantee and keeps
 * the session on its shared-storage layout, where every stored act is
 * replayed after a restart.
 */

/** The lock manager shape the session asks for (`navigator.locks.request`). */
export interface ProcessLockManager {
	request: (name: string, task: () => Promise<void>) => Promise<unknown>;
}

/**
 * Create a lock manager that runs tasks for one name one at a time, in the
 * order they asked.
 *
 * @returns The lock manager.
 */
export const createProcessLocks =
	function createProcessLocks(): ProcessLockManager {
		const tails = new Map<string, Promise<void>>();
		return {
			request(name, task) {
				const previous = tails.get(name) ?? Promise.resolve();
				const held = (async () => {
					await previous;
					await task();
				})();
				const tail = (async () => {
					try {
						await held;
					} catch {
						// The caller of this request sees the failure; the next holder runs.
					}
				})();
				tails.set(name, tail);
				void (async () => {
					await tail;
					if (tails.get(name) === tail) {
						tails.delete(name);
					}
				})();
				return held;
			},
		};
	};
