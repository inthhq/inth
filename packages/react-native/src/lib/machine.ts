/**
 * A state machine for the main entry, without the optional `@inth/sdk` peer.
 *
 * The contract-1 code (the client, the presenter mirror, the ATT sequence)
 * ships in every app, and `@inth/sdk/runtime/fsm` is not there unless the
 * app also runs contract 2 or web. So a lifecycle here is a discriminated
 * union, one pure `transition` function over it, and this runner: it keeps
 * the current state, opens a scope for it, and closes that scope the moment
 * the state is left. Timers and listeners a state starts go on its scope, so
 * none of them outlives the state that wanted them.
 *
 * It has the semantics of `runFSM`: a transition that returns the same
 * object stays in the state and keeps its scope; any other object enters
 * the returned state with a fresh one. Events sent while a handler runs are
 * queued and applied in order once it returns.
 */

/** What one state owns until it is left. */
export interface StateScope {
	/** False once the machine has left the state this scope belongs to. */
	readonly active: boolean;
	/** Calls `run` after `ms`, unless the state ends first. Returns a cancel. */
	readonly setTimeout: (run: () => void, ms: number) => () => void;
	/** Runs `cleanup` when the state ends, or now if it already has. */
	readonly onExit: (cleanup: () => void) => void;
}

/** A scope, with the close its runner calls. */
export interface OpenStateScope extends StateScope {
	readonly close: () => void;
}

/**
 * Open a scope. Exported for code that owns a lifetime without a machine,
 * such as one effect's run.
 *
 * @returns The open scope.
 */
export const openStateScope = function openStateScope(): OpenStateScope {
	let active = true;
	const cleanups = new Set<() => void>();
	const track = (cleanup: () => void): (() => void) => {
		const once = (): void => {
			if (cleanups.delete(once)) {
				cleanup();
			}
		};
		cleanups.add(once);
		return once;
	};
	return {
		get active() {
			return active;
		},
		close() {
			active = false;
			for (const cleanup of [...cleanups]) {
				cleanup();
			}
		},
		onExit(cleanup) {
			if (active) {
				track(cleanup);
			} else {
				cleanup();
			}
		},
		setTimeout(run, ms) {
			if (!active) {
				return () => undefined;
			}
			const timer = setTimeout(() => {
				// oxlint-disable-next-line no-use-before-define -- The timer fires after `cancel` exists.
				cancel();
				run();
			}, ms);
			const cancel = track(() => {
				clearTimeout(timer);
			});
			return cancel;
		},
	};
};

/** A running machine. */
export interface Machine<State extends { readonly kind: string }, Event> {
	/** The current state. */
	readonly state: () => State;
	/** Apply `event`; queued when sent from inside a handler. */
	readonly send: (event: Event) => void;
}

/**
 * Run a machine.
 *
 * @param initial - The state it starts in; its handler runs at once.
 * @param transition - The next state for an event, or the same object to stay.
 * @param enter - Work a state owns, started when it is entered.
 * @returns The machine.
 */
export const runMachine = function runMachine<
	State extends { readonly kind: string },
	Event,
>(
	initial: State,
	transition: (state: State, event: Event) => State,
	enter: (state: State, scope: StateScope) => void = () => undefined
): Machine<State, Event> {
	let state = initial;
	let scope = openStateScope();
	let draining = false;
	const queue: Event[] = [];
	const drain = (): void => {
		draining = true;
		try {
			for (
				let event = queue.shift();
				event !== undefined;
				event = queue.shift()
			) {
				const next = transition(state, event);
				if (next !== state) {
					scope.close();
					state = next;
					scope = openStateScope();
					enter(state, scope);
				}
			}
		} finally {
			draining = false;
		}
	};
	draining = true;
	try {
		enter(state, scope);
	} finally {
		draining = false;
	}
	if (queue.length > 0) {
		drain();
	}
	return {
		send(event) {
			queue.push(event);
			if (!draining) {
				drain();
			}
		},
		state: () => state,
	};
};
