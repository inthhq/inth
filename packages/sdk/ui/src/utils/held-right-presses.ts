/**
 * Right presses made on a stand-in surface, such as a first paint, before
 * the live session is ready. A stand-in records nothing, so a press on the
 * right `PrivacyChoicesLink` or a persistent link names waits here and
 * replays on the live surface's persistent links once that surface has an
 * envelope. A click is never dropped, and a right pressed twice before
 * then is pressed once.
 */

import type {
	SurfaceBoundActions,
	SurfaceHost,
	SurfaceState,
} from './envelope-controller-types';

interface HeldPress {
	readonly control: string;
	readonly host: SurfaceHost;
	readonly right: string | undefined;
}

/** What {@link HeldRightPresses.replay} needs from the surface it presses on. */
export type RightPressTarget = Pick<SurfaceState, 'envelope' | 'persistent'>;

/** @internal */
export interface HeldRightPresses {
	/** Holds a press, keeping one per control and right. */
	hold: (control: string, host: SurfaceHost, right?: string) => void;
	/**
	 * `state` with its persistent links' right presses held. The same
	 * state, or one it already returned, gives back the same object, so a
	 * framework's equality checks still hold.
	 */
	holdOn: <State extends RightPressTarget>(state: State) => State;
	/**
	 * Presses each held right on `target`'s persistent links, once, when it
	 * has an envelope. Without one the presses keep waiting. Pass the live
	 * surface, or a stand-in that holds presses itself.
	 */
	replay: (target: RightPressTarget | null | undefined) => void;
	/** How many presses wait. */
	readonly size: number;
}

/**
 * Creates the hold a framework puts between its stand-in surface and its
 * live session.
 *
 * @param options.onHold - Runs on each held press, for example to start a
 * deferred engine that has not started loading.
 * @internal
 */
export const createHeldRightPresses = function createHeldRightPresses(
	options: { onHold?: () => void } = {}
): HeldRightPresses {
	const held = new Map<string, HeldPress>();
	const wrapped = new WeakMap<object, object>();
	const heldStates = new WeakSet<object>();

	const hold = (control: string, host: SurfaceHost, right?: string): void => {
		const key = `${control}\u0000${right ?? ''}`;
		if (!held.has(key)) {
			held.set(key, { control, host, right });
		}
		options.onHold?.();
	};

	const holding = (actions: SurfaceBoundActions): SurfaceBoundActions => ({
		...actions,
		as: (source) => holding(actions.as(source)),
		pressRight: hold,
	});

	return {
		hold,
		holdOn: <State extends RightPressTarget>(state: State): State => {
			if (heldStates.has(state)) {
				return state;
			}
			const known = wrapped.get(state);
			if (known) {
				return known as State;
			}
			const next = {
				...state,
				persistent: {
					...state.persistent,
					actions: holding(state.persistent.actions),
				},
			};
			wrapped.set(state, next);
			heldStates.add(next);
			return next;
		},
		replay: (target) => {
			if (!target?.envelope || held.size === 0) {
				return;
			}
			const presses = [...held.values()];
			held.clear();
			for (const press of presses) {
				target.persistent.actions.pressRight(
					press.control,
					press.host,
					press.right
				);
			}
		},
		get size() {
			return held.size;
		},
	};
};
