/**
 * The session's lifecycle machine, in a module of its own with nothing but
 * the FSM: `session.ts` runs it, and tooling reads it without loading the
 * session. The native transition fixtures
 * (`packages/native-protocol/session/machines.json`) are generated from it.
 * Not public API: `session/index.ts` does not export it.
 */
import { createFSM } from '../vendor/xstate-fsm';
import type { SessionStatus } from './view';

export type SessionPhase =
	| 'disposed'
	| 'failed'
	| 'idle'
	| 'ready'
	| 'refreshing'
	| 'startFailed'
	| 'starting';

export interface PhaseContext {
	/** The backend answered 404 on init, manifest, state or commands: the project has no Inth policies enabled. */
	unconfigured: boolean;
	/** In `refreshing`: a refresh of a failed session, whose gates stay held until `/init` answers. */
	held: boolean;
	/** In `disposed`: the status the session had. */
	last: SessionStatus;
}

export type PhaseEvent =
	| { type: 'start' }
	| { type: 'started' }
	| { type: 'startFailed' }
	| { type: 'unconfigured' }
	| { type: 'refresh' }
	| { type: 'refreshed' }
	| { type: 'refreshFailed' }
	| { type: 'dispose' };

/**
 * The session's lifecycle. Every change of `status` is one of its
 * transitions.
 *
 * - `idle`: built; `start()` not called (`pending`).
 * - `starting`: start-up runs (`pending`; `refreshing` once it began from
 *   the `/init` answer the last page kept, `Core.keptStart`). It owns that work: a
 *   `dispose()` or a 404 ends it, and what is still in flight applies
 *   nothing.
 * - `startFailed`: start-up ended before `ready` (`failed`); `start()` and
 *   any refresh run it again.
 * - `ready`: start-up finished. It owns the retries of a first `/state`
 *   read that failed. A later `start()` runs start-up again, as the native
 *   SDKs' parity cases expect.
 * - `refreshing`: `/init` runs again. A refresh of a failed session keeps
 *   its gates held (`held`) and, if `/init` fails, it stays failed.
 * - `failed`: a 404 after start-up; a successful `/init` ends it.
 * - `disposed`: no timer runs, nothing new is built, stored or published.
 *   The person's acts still in the outbox are still sent.
 */
export const sessionMachine = createFSM<
	PhaseContext,
	PhaseEvent,
	Record<SessionPhase, unknown>
>({
	context: { held: false, last: 'pending', unconfigured: false },
	initial: 'idle',
	states: {
		disposed: {},
		failed: {
			on: {
				dispose: { context: { last: 'failed' }, target: 'disposed' },
				refresh: { context: { held: true }, target: 'refreshing' },
				refreshed: { context: { unconfigured: false }, target: 'ready' },
				start: { context: { unconfigured: false }, target: 'starting' },
			},
		},
		idle: {
			on: {
				dispose: { target: 'disposed' },
				start: { target: 'starting' },
				unconfigured: {
					context: { unconfigured: true },
					target: 'startFailed',
				},
			},
		},
		ready: {
			on: {
				dispose: { context: { last: 'ready' }, target: 'disposed' },
				refresh: { context: { held: false }, target: 'refreshing' },
				start: { target: 'starting' },
				unconfigured: { context: { unconfigured: true }, target: 'failed' },
			},
		},
		refreshing: {
			on: {
				dispose: { context: { last: 'refreshing' }, target: 'disposed' },
				refreshFailed: ({ context }) => ({
					context: { held: false },
					target: context.held ? 'failed' : 'ready',
				}),
				refreshed: {
					context: { held: false, unconfigured: false },
					target: 'ready',
				},
				unconfigured: {
					context: { held: false, unconfigured: true },
					target: 'failed',
				},
			},
		},
		startFailed: {
			on: {
				dispose: { context: { last: 'failed' }, target: 'disposed' },
				start: { context: { unconfigured: false }, target: 'starting' },
				unconfigured: { context: { unconfigured: true } },
			},
		},
		starting: {
			on: {
				dispose: { target: 'disposed' },
				startFailed: { target: 'startFailed' },
				started: { target: 'ready' },
				unconfigured: {
					context: { unconfigured: true },
					target: 'startFailed',
				},
			},
		},
	},
});
