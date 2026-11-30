/**
 * Macrotask-debounced write scheduler.
 *
 * Multiple writes requested within a single tick coalesce into one
 * storage write. The write runs in a later macrotask so synchronous
 * cookie/localStorage work does not sit on the user interaction path
 * that just updated the kernel and UI.
 *
 * The write runs in the very next macrotask (`setTimeout(0)`), and the
 * kernel's save outbox counts on it: a save is sent no earlier than the
 * macrotask after the commit whose listener scheduled the write, and timers
 * with the same delay run in the order they were set, so the recorded
 * choice is stored before its request leaves. A longer delay would break
 * that ordering, so a new request never waits behind a retry's timer.
 *
 * A write that storage refused (`'retry'`) runs again after 1, 4 and 16
 * seconds, the round persistence gives write code that failed to load
 * (`../mount.ts`). After that it stays owed until the next `schedule()` or
 * `flush()`.
 */
export interface WriteScheduler {
	/** Request a write in a later macrotask. Idempotent within a tick. */
	schedule: () => void;
	/**
	 * Run the write synchronously now. No-op when nothing is scheduled.
	 * Useful for tests and for flushing on dispose.
	 */
	flush: () => void;
	/** Drop a queued write without running it. */
	cancel: () => void;
}

const RETRY_BASE_MS = 1000;
const RETRIES = 3;

export const createWriteScheduler = function createWriteScheduler(
	write: () => 'retry' | undefined
): WriteScheduler {
	let pending = false;
	let timer: ReturnType<typeof setTimeout> | null = null;
	// How many retries of a refused write ran or wait on `timer`; 0 while
	// `timer` is the next macrotask's.
	let retries = 0;

	const cancel = function cancel(): void {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
		pending = false;
		retries = 0;
	};

	const run = function run(): void {
		timer = null;
		pending = false;
		if (write() !== 'retry') {
			retries = 0;
			return;
		}
		pending = true;
		// A `schedule()` from inside the write set its own timer.
		if (timer === null && retries < RETRIES) {
			timer = setTimeout(run, RETRY_BASE_MS * 4 ** retries);
			retries += 1;
		}
	};

	return {
		cancel,
		flush() {
			if (!pending) {
				return;
			}
			cancel();
			run();
		},
		schedule() {
			pending = true;
			if (timer !== null && retries === 0) {
				return;
			}
			if (timer !== null) {
				clearTimeout(timer);
			}
			retries = 0;
			timer = setTimeout(run, 0);
		},
	};
};
