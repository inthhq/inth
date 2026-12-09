/**
 * `@inth/nitro-ui/session`: policies consent session and session hooks.
 *
 * This entry runs `@inth/sdk/session` in Hermes, so an app that imports it
 * installs `@inth/sdk`. The main entry never imports it, so the core
 * session engine stays out of the default entry.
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
} from '../hooks/use-consent-session';
export type {
	ConsentControl,
	ContinueOptions,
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
export { createMmkvSessionStore, type MmkvLike } from './mmkv-store';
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
