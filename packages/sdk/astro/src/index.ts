/**
 * `@inth/astro` — consent management for Astro on the policies session.
 */

export { inth, inth as default, resolveOptions } from './integration';
export { createConsentMiddleware } from './create-consent-middleware';
export type { ConsentMiddlewareOptions } from './create-consent-middleware';
export { hosted, manifest } from './mode';
export type {
	AstroConsentMode,
	AstroManifestMode,
	AstroManifestModeOptions,
	HostedMode,
} from './mode';
export type { AstroTestingMode, AstroTestingModeOptions } from './testing';
export { policyPacks } from '@inth/sdk/session';
export type { PolicyPacksOptions } from '@inth/sdk/session';
export type {
	AstroConsentSession,
	AstroServerConfig,
	InthAstroOptions,
	InthClientOptionsExtension,
	InthColorScheme,
	InthI18nOptions,
	InthIABOptions,
	InthLocals,
	InthMiddlewareOptions,
	InthResolvedOptions,
	InthUIAdapterName,
} from './inth-options.model';
export type {
	ConsentDialogAdapter,
	ConsentDialogContext,
	ConsentDialogHandle,
	ConsentDialogKind,
	ConsentDialogSurfaceLoader,
} from './ui/register-dialog-adapter';
export {
	registerDialogAdapter,
	registerDialogSurface,
} from './ui/register-dialog-adapter';
export type { ConsentRuntime, ConsentRuntimeOptions } from '@inth/sdk/runtime';

// Re-exported so an app can stay inside `@inth/astro` for the common types.
export type {
	AllConsentNames,
	CategoryDecision,
	ClearOnRevocationConfig,
	ConsentSnapshot,
	ConsentState,
	ExperimentArmName,
	ExperimentAssignment,
	HasTarget,
	LegalLinks,
	ResolvedVendor,
	Script,
	ScriptCallbackInfo,
	StorageConfig,
	TCData,
	TCDataOutsideTCF,
	VendorChoice,
} from '@inth/sdk/engine';
export type { Theme } from '@inth/sdk/ui/theme';
export { defineTheme } from '@inth/sdk/ui/theme';
