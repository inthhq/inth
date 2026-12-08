/**
 * The module hooks of `@inth/solid`: each runs one browser module (script
 * loader, network blocker, iframe blocker, persistence) on the provider's
 * kernel for the life of the calling component.
 */
// oxlint-disable oxc/no-barrel-file -- One entry for the four module hooks, as in `@inth/react`.
export {
	type IframeBlockerHandle,
	type UseIframeBlockerOptions,
	useIframeBlocker,
} from './module-hooks/iframe-blocker';
export {
	type BlockedRequestInfo,
	type NetworkBlockerHandle,
	type NetworkBlockerRule,
	type UseNetworkBlockerOptions,
	useNetworkBlocker,
} from './module-hooks/network-blocker';
export {
	type PersistenceHandle,
	type PersistenceOptions,
	type UsePersistenceOptions,
	usePersistence,
} from './module-hooks/persistence';
export {
	type Script,
	type ScriptLoaderDebugEvent,
	type ScriptLoaderHandle,
	type UseScriptLoaderOptions,
	useScriptLoader,
} from './module-hooks/script-loader';
