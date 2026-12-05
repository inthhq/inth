/**
 * The built-in consent surfaces.
 *
 * These are optional. Everything they render is reachable through the hooks and
 * the headless components, so an app that designs its own banner imports nothing
 * from here.
 */

export { ConsentBanner } from './consent-banner';
export type { ConsentBannerProps } from './consent-banner';
export { ConsentDialog } from './consent-dialog';
export type { ConsentDialogProps } from './consent-dialog';
export {
	ConsentIabDrawer,
	seedConsentIabSelection,
} from './consent-iab-drawer';
export type {
	ConsentIabDrawerRootProps,
	ConsentIabInitialSelection,
} from './consent-iab-drawer';
export type {
	ConsentIabCopy,
	ConsentIabCopyOverrides,
} from './consent-iab-drawer';
export type {
	ConsentIabDialogData,
	ConsentIabDisplayConsentRow,
	ConsentIabDisplayModel,
	ConsentIabDisplayRow,
	ConsentIabDisplayRowKind,
	ConsentIabDisplayStackRow,
	ConsentIabDisplayToggle,
	ConsentIabProcessedFeature,
	ConsentIabProcessedPurpose,
	ConsentIabProcessedSpecialFeature,
	ConsentIabProcessedStack,
	ConsentIabProcessedVendor,
	ConsentIabSelection,
	ConsentIabTab,
	ConsentIabVendorId,
} from './iab-display.model';
export { ConsentPreferences } from './consent-preferences';
export type { ConsentPreferencesProps } from './consent-preferences';
export {
	CONSENT_APPEARANCES,
	CONSENT_COLOR_SCHEMES,
	CONSENT_FIRST_LAYERS,
	CONSENT_PRESENTATIONS,
	CONSENT_SAVE_PLACEMENTS,
	consentColorsFor,
	createConsentTheme,
	defaultConsentTheme,
	resolveConsentColorScheme,
	resolveConsentTypeRoles,
} from './theme/create-consent-theme';
export type {
	ConsentAppearance,
	ConsentColorScheme,
	ConsentFirstLayer,
	ConsentPresentation,
	ConsentSavePlacement,
	ConsentTheme,
	ConsentNativeSlot,
	ConsentNativeSlotStyle,
	ConsentNativeThemeColors,
	ConsentThemeColorOptions,
	ConsentThemeColors,
	ConsentThemeMotion,
	ConsentThemeOptions,
	ConsentThemeRadius,
	ConsentThemeSpacing,
	ConsentFontName,
	ConsentThemeTypography,
	ConsentTypeRoles,
	ConsentTypeStyle,
} from './theme/create-consent-theme';
export {
	CONSENT_THEME_PARTS,
	isConsentThemePart,
} from './theme/consent-theme-parts';
export type {
	ConsentPartStyles,
	ConsentThemePart,
} from './theme/consent-theme-parts';
export { useConsentStyles } from './theme/use-consent-styles';
export type { ConsentStyles } from './theme/use-consent-styles';
