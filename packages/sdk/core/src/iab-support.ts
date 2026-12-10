/**
 * `@inth/sdk/iab-support` — what `@inth/sdk/iab` and the IAB surfaces need
 * from core: the banner summary, the vendor list after publisher
 * restrictions and the IAB controls registry. The restriction helpers live
 * here, not in `@inth/sdk/iab`, so DevTools in a non-IAB bundle can use them.
 *
 * The root entry re-exports the summary and the registry too. Importing
 * them from here keeps a lazily loaded IAB chunk from using the root entry,
 * which a bundler that splits by file (esbuild) would then treat as needed
 * and load, with the kernel it re-exports, beside any first-load module that
 * imports the root entry for something else.
 *
 * @packageDocumentation
 */

export {
	applyPublisherRestrictionsToGVL,
	type IABLegitimateInterestState,
	introducedLegitimateInterest,
	type IntroducedLegitimateInterest,
	isLegitimateInterestAllowed,
} from './libs/effective-vendor-list.model';
export {
	DEFAULT_IAB_CONSENT_STORAGE_DAYS,
	formatIABConsentStorage,
	IAB_BANNER_MAX_DISPLAY_ITEMS,
	resolveIABBannerCopy,
	resolveIABBannerSummary,
	resolveIABConsentStorageDays,
} from './libs/iab-banner-summary';
export type {
	IABBannerCopy,
	ResolveIABBannerSummaryOptions,
} from './libs/iab-banner-summary';
export {
	getIABControls,
	registerIABControls,
	subscribeIABControls,
} from './modules/iab-controls';
export type { IABSaveContext, KernelIABControls } from './modules/iab-controls';
export {
	commitDeferredFirstPaintTap,
	getKernelSession,
	onKernelSession,
	wakeKernelSession,
} from './session/session-kernel-bridge';
// A visitor's save on a banner that shows a choice software prepared.
export {
	endPreparedChoice,
	readSurfaceHandoff,
	takePreparedSave,
} from './surface-session/handoff-slot';
export {
	announceAgentAnswer,
	readSessionHandoff,
	setSessionHandoff,
	subscribeAgentAnswers,
	subscribeSessionHandoff,
} from './surface-session/session-handoff';
export type {
	SessionHandoff,
	SessionHandoffOwner,
} from './surface-session/session-handoff';
