declare module '#inth/composables' {
	export {
		consentConfigKey,
		useConsentConfig,
	} from './runtime/composables/config';
	export { useConsentActiveUI } from './runtime/composables/use-consent-active-ui';
	export { useConsentComponent } from './runtime/composables/use-consent-component';
	export {
		createDefaultIabSelection,
		useConsentIabSave,
		useConsentIabSelection,
		useConsentIabStore,
		type ConsentIabSelection,
		type IabConsentSaveInput,
		type IabPreferenceTab,
	} from './runtime/composables/use-consent-iab-selection';
	export {
		useConsent,
		useConsentSave,
		type ConsentSaveInput,
	} from './runtime/composables/use-consent';
	export { useIabTranslations } from './runtime/composables/use-iab-translations';
	export { useConsentInit } from './runtime/composables/use-consent-init';
	export { useConsentLanguage } from './runtime/composables/use-consent-language';
	export { useRequestRegion } from './runtime/composables/use-request-region';
}
