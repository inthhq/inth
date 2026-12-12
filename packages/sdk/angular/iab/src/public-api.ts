/**
 * `@inth/angular/iab`: the folding IAB TCF banner and preference centre, its
 * stylesheets and copy.
 *
 * @packageDocumentation
 */

export {
	IAB_CONSENT_FOLDING_BODY as ɵIAB_CONSENT_FOLDING_BODY,
	IABConsentBanner,
} from './iab-consent-banner';
export type { IABBannerButton, IABPreferenceTab } from './iab-consent-banner';
// Private (`ɵ`): the IAB surfaces' stylesheets.
export { IAB_DIALOG_SHEETS as ɵIAB_DIALOG_SHEETS } from './iab-dialog-sheets';
export { IAB_FIRST_PAINT_SHEETS as ɵIAB_FIRST_PAINT_SHEETS } from './iab-first-paint-sheets';
export { resolveIABCopy } from '@inth/sdk/surface-state';
export type { ResolvedIABCopy } from '@inth/sdk/surface-state';
