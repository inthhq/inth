/**
 * IAB TCF 2.4 Solid components and hooks.
 *
 * This entry holds the IAB-specific UI. It loads only when imported from
 * `@inth/solid/iab`.
 *
 * Turn IAB on with the provider's `iab` option: the provider then mounts
 * the CMP when the visitor's policy enables the `iab-tcf` adapter.
 *
 * @example
 * ```tsx
 * import { InthProvider } from '@inth/solid';
 * import { IABConsentBanner } from '@inth/solid/iab';
 *
 * <InthProvider options={{ projectUrl: '/api/inth', iab: { cmpId: 28 } }}>
 * 	<IABConsentBanner />
 * </InthProvider>
 * ```
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- A package entry.
export {
	IABConsentBanner,
	type IABConsentBannerProps,
} from './components/iab/iab-prompt';
export {
	type HeadlessIABBannerAction,
	type HeadlessIABBannerState,
	type HeadlessIABDialogAction,
	type HeadlessIABDialogState,
	type HeadlessIABPreferenceTab,
	type UseHeadlessIABConsentUIResult,
	useHeadlessIABConsentUI,
} from './components/iab/use-headless-iab-consent-ui';
export type { IABControls, SolidIABState } from './components/iab/use-iab';
