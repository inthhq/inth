/**
 * Runs a compact FSM (`vendor/xstate-fsm`) and the work each state owns.
 *
 * The FSM only decides the next state. This runner adds the one thing it
 * leaves out: effects. Each time the machine enters a state, the state's
 * `enter` handler gets a fresh scope. Timers and listeners started through
 * the scope stop when the machine leaves that state, and `scope.active`
 * turns false, so a late async result can tell it no longer belongs.
 *
 * A state's scope ends whenever the snapshot changes, including a change to
 * context only. Events sent from inside a handler run after the current
 * event finishes, in the order sent.
 */
import type {
	EventObject,
	FSM,
	FSMSnapshot,
	MachineContext,
} from '../vendor/xstate-fsm';

export interface StateScope {
	/** False once the machine has left the state this scope belongs to. */
	readonly active: boolean;
	/** Calls `run` after `ms`, unless the state ends first. Returns a cancel. */
	setTimeout: (run: () => void, ms: number) => () => void;
	/** Adds `listener` until the state ends. Returns a remove. */
	listen: (
		target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
		type: string,
		listener: () => void
	) => () => void;
	/**
	 * Runs `cleanup` when the state ends, such as aborting a request the
	 * state started. Runs it at once if the state has already ended.
	 */
	onExit: (cleanup: () => void) => void;
}

export type EnterHandlers<
	TContext extends MachineContext,
	TState extends string,
> = {
	[K in TState]?: (
		snapshot: FSMSnapshot<TContext, K>,
		scope: StateScope
	) => void;
};

export interface FSMRunner<
	TContext extends MachineContext,
	TEvent extends EventObject,
	TState extends string,
> {
	getSnapshot: () => FSMSnapshot<TContext, TState>;
	/** The current state is one of `states`. */
	matches: (...states: TState[]) => boolean;
	send: (event: TEvent) => void;
}

const NOTHING = (): void => undefined;

interface OpenScope extends StateScope {
	close: () => void;
}

const openScope = function openScope(): OpenScope {
	let active = true;
	const cleanups = new Set<() => void>();
	const track = (cleanup: () => void): (() => void) => {
		const once = () => {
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
			for (const cleanup of cleanups) {
				cleanup();
			}
		},
		listen(target, type, listener) {
			if (!active) {
				return NOTHING;
			}
			target.addEventListener(type, listener);
			return track(() => target.removeEventListener(type, listener));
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
				return NOTHING;
			}
			const timer = setTimeout(() => {
				// oxlint-disable-next-line no-use-before-define -- The timer fires after `cancel` exists.
				cancel();
				run();
			}, ms);
			const cancel = track(() => clearTimeout(timer));
			return cancel;
		},
	};
};

export const runFSM = function runFSM<
	TContext extends MachineContext,
	TEvent extends EventObject,
	TState extends string,
>(
	logic: FSM<TContext, TEvent, TState>,
	enter: EnterHandlers<TContext, TState> = {}
): FSMRunner<TContext, TEvent, TState> {
	let snapshot = logic.initialState;
	let scope = openScope();
	let draining = false;
	const queue: TEvent[] = [];

	const runEnter = () => {
		const handler = enter[snapshot.value] as
			| ((value: FSMSnapshot<TContext, TState>, scope: StateScope) => void)
			| undefined;
		handler?.(snapshot, scope);
	};

	const drain = () => {
		draining = true;
		try {
			for (let event = queue.shift(); event; event = queue.shift()) {
				const [next] = logic.transition(snapshot, event);
				if (next !== snapshot) {
					scope.close();
					snapshot = next;
					scope = openScope();
					runEnter();
				}
			}
		} finally {
			draining = false;
		}
	};

	draining = true;
	try {
		runEnter();
	} finally {
		draining = false;
	}
	if (queue.length > 0) {
		drain();
	}

	return {
		getSnapshot: () => snapshot,
		matches: (...states) => states.includes(snapshot.value),
		send(event) {
			queue.push(event);
			if (!draining) {
				drain();
			}
		},
	};
};
