declare module '#inth/composables' {
	export {
		consentConfigKey,
		useConsentConfig,
	} from './runtime/composables/config';
	export { useConsentActiveUI } from './runtime/composables/use-consent-active-ui';
	export { useConsentComponent } from './runtime/composables/use-consent-component';
	export {
		createDefaultIABSelection,
		useConsentIABSave,
		useConsentIABSelection,
		useConsentIABStore,
		type ConsentIABSelection,
		type IABConsentSaveInput,
		type IABPreferenceTab,
	} from './runtime/composables/use-consent-iab-selection';
	export {
		useConsent,
		useConsentSave,
		type ConsentSaveInput,
	} from './runtime/composables/use-consent';
	export { useIABTranslations } from './runtime/composables/use-iab-translations';
	export { useConsentInit } from './runtime/composables/use-consent-init';
	export { useConsentLanguage } from './runtime/composables/use-consent-language';
	export { useRequestRegion } from './runtime/composables/use-request-region';
}
