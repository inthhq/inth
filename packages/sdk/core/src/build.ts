/** Node-only manifest generation for framework build integrations. */
export type { ConsentManifest } from '@inth/sdk-schema/types';
export { createDialogChunkPlugin } from './build-dialog-chunk.model';
export type { DialogChunkPlugin } from './build-dialog-chunk.model';
export {
	DEFERRED_SHEET_SPECIFIERS,
	findModuleInChunkGraph,
	renderStaticBannerSheets,
} from './build-static-banner.model';
export type {
	StaticBannerChunk,
	StaticBannerRenderer,
	StaticBannerSheet,
} from './build-static-banner.model';
export {
	inspectStaticUserConfigProjectUrl,
	loadUserConfigProjectUrl,
	loadUserConfigProjectUrlResult,
	pickSharedProjectUrl,
	readStaticUserConfigProjectUrl,
} from './build-user-config.model';
export type {
	StaticUserConfigProjectUrlResult,
	UserConfigProjectUrlLoadResult,
	UserConfigProjectUrlOptions,
} from './build-user-config.model';
export { loadBuildManifest } from './build.api';
export {
	INTH_VERSION_HEADER,
	inthVersionHeaders,
} from './libs/inth-version-header';
export {
	GENERATED_MODULE_ID,
	MANIFEST_CACHE_DIR,
	writeManifestCacheModule,
} from './build-integration/cache-module';
export type {
	GeneratedManifestModule,
	ManifestCacheFiles,
} from './build-integration/cache-module';
export {
	CONSENT_CHUNK_GROUP,
	CONSENT_CHUNK_GROUPS,
	CONSENT_SHARED_CHUNK_GROUP,
	consentChunkGroupsConfig,
	shouldGroupConsentChunks,
} from './build-integration/chunk-groups';
export type {
	ConsentChunkGroup,
	ConsentChunkGroupsBuild,
	ConsentChunkGroupsConfig,
	ConsentManifestBuildConfig,
	ConsentManifestConfigContext,
	ConsentManifestUserConfig,
	ManifestPluginConfig,
	ManifestPluginContext,
} from './build-integration/chunk-groups';
export {
	assertManifestClaimedForBuild,
	isTemporarySandboxUrl,
	UnclaimedSandboxBuildError,
	verifyProjectClaimedForBuild,
} from './build-integration/claim-probe';
export {
	findUserConfig,
	legacyEnvName,
	readBuildEnv,
	readBuildEnvEntry,
	USER_CONFIG_FILES,
} from './build-integration/env';
export type {
	BuildEnvSource,
	ManifestBuildCommand,
	ManifestBuildErrorMode,
	ManifestBuildLogger,
	ManifestBuildPolicy,
} from './build-integration/env';
export {
	loadManifestForBuild,
	loadV3ManifestForBuild,
} from './build-integration/manifest-fetch';
export type {
	ConsentManifestPluginOptions,
	InitPrefetchOptions,
	ManifestBuildOptions,
} from './build-integration/manifest-fetch';
export {
	consentManifest,
	createConsentManifestPlugin,
} from './build-integration/vite-plugin';
export type {
	ConsentManifestPlugin,
	ConsentManifestPluginDefaults,
	ManifestHtmlContext,
	ManifestPluginResolveContext,
} from './build-integration/vite-plugin';
export {
	CORE_CHUNK_MODULES,
	CORE_FIRST_LOAD_MODULES,
	CORE_SURFACE_CONFIG_MODULES,
	coreModuleFile,
	coreModulePattern,
} from './core-chunk-modules';
