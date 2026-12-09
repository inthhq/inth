/**
 * `@inth/react-native/session` — Policies consent session for React Native.
 *
 * Runs `@inth/sdk/session` in Hermes, so an app that imports this subpath
 * installs `@inth/sdk`. The root entry never imports it, keeping the session
 * runtime out of the default bundle.
 *
 * @packageDocumentation
 */

export {
	useConsentSession,
	useContinue,
	useControl,
	useEnvelope,
	useHas,
	useSessionText,
	type ConsentControl,
	type ContinueOptions,
} from '../hooks/use-consent-session';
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
export type { SessionSlotText, SessionText } from './session-text';
export type {
	ConsentSession,
	HasTarget,
	PressOptions,
	SessionGateResult,
} from './types';
