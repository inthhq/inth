/**
 * The SDK's state machines: XState's compact FSM (`createFSM`, copied into
 * `vendor/xstate-fsm`) and `runFSM`, which runs one with the work each state
 * owns. Framework and UI packages import both from here, so every package
 * shares one copy.
 */
export { createFSM } from '../vendor/xstate-fsm';
export type {
	EventObject,
	FSM,
	FSMSnapshot,
	MachineContext,
} from '../vendor/xstate-fsm';
export { runFSM } from '../libs/run-fsm';
export type { EnterHandlers, FSMRunner, StateScope } from '../libs/run-fsm';
