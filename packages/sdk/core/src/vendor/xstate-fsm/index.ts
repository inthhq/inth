/**
 * The compact FSM from XState v6 (`xstate/fsm`), copied in until XState v6 is
 * stable. See ./fsm.ts for the source and license.
 */
export { createFSM, setup } from './fsm';
export type {
	FSM,
	FSMConfig,
	FSMSnapshot,
	FSMTransitionResult,
} from './fsm';
export type { EventObject, MachineContext } from './base.types';
export { types } from './schema.types';
