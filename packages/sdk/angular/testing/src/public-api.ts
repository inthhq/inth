/**
 * `@inth/angular/testing`: `testing()`, which runs the consent flow
 * with no backend, and Angular CDK component harnesses for the Inth
 * consent surfaces, for your own TestBed tests.
 *
 * The trigger renders into `<body>`: find it with
 * `TestbedHarnessEnvironment.documentRootLoader(fixture)`. The banners,
 * widget, gate, buttons and switches render in place, so
 * `TestbedHarnessEnvironment.loader(fixture)` finds them too.
 *
 * @packageDocumentation
 */

export { ConsentBannerHarness } from './consent-banner-harness';
export type { ConsentBannerHarnessFilters } from './consent-banner-harness';
export { ConsentButtonHarness } from './consent-button-harness';
export type { ConsentButtonHarnessFilters } from './consent-button-harness';
export { ConsentBannerTriggerHarness } from './consent-banner-trigger-harness';
export type { ConsentBannerTriggerHarnessFilters } from './consent-banner-trigger-harness';
export { ConsentGateHarness } from './consent-gate-harness';
export type { ConsentGateHarnessFilters } from './consent-gate-harness';
export { ConsentWidgetHarness } from './consent-widget-harness';
export type { ConsentWidgetHarnessFilters } from './consent-widget-harness';
export { IABConsentBannerHarness } from './iab-consent-banner-harness';
export type {
	IABConsentBannerHarnessFilters,
	IABConsentBannerTab,
} from './iab-consent-banner-harness';
export { SwitchHarness } from './switch-harness';
export type { SwitchHarnessFilters } from './switch-harness';
export { testing } from './testing';
export type { ConsentTesting, TestingModeOptions } from './testing';
