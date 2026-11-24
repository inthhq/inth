/**
 * `@inth/react-native/session`: opt in to contract 2 (policy packs v2).
 *
 * This entry runs `@inth/sdk/session` in Hermes, so an app that imports it
 * installs `@inth/sdk`. The main entry never imports it: a contract-1 app
 * ships none of it.
 *
 * @packageDocumentation
 */

export {
	createNativeConsentSession,
	type NativeConsentSession,
	type NativeConsentSessionOptions,
} from './create-native-session';
export {
	createHydratedSessionStore,
	createMemorySessionStore,
	type AsyncKeyValueStore,
	type HydratedSessionStore,
	type HydratedStoreOptions,
	type SessionKeyValueStore,
} from './hydrated-store';
export {
	buildNativeGateState,
	connectNativeGate,
	type NativeGateContext,
	type NativeGateSink,
} from './native-gate-state';
export { createProcessLocks, type ProcessLockManager } from './process-locks';
