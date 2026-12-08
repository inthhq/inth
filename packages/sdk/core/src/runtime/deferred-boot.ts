/**
 * `@inth/sdk/runtime/deferred-boot` — builds the pending snapshot a
 * client-rendered provider reads before its policy session has loaded, plus
 * lightweight static-banner boot helpers shared by framework SPAs.
 *
 * @packageDocumentation
 * @internal
 */

export { pendingBootSnapshot } from './pending-snapshot';
export type { PendingSnapshotOptions } from './pending-snapshot';
export {
	applyStaticBannerChoice,
	clearPendingStaticTap,
	pendingStaticTapMatchesScope,
	readPendingStaticTap,
	staticBannerChoicePurposes,
	storePendingStaticTap,
	hasImmediateStaticBannerScript,
	hasStaticBannerInDom,
	isStaticBannerShownInDom,
	removeStaticBannerFromDom,
	resolvedStaticBannerSnapshot,
	startEarlyStaticBannerScripts,
	staticBannerHas,
	staticBannerInitialGates,
	watchStaticBannerWake,
	whenNotPressingStaticBanner,
} from './static-banner-boot';
export type {
	PendingStaticTap,
	WatchStaticBannerWakeOptions,
} from './static-banner-boot';
