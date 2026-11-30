/**
 * `@inth/react/transports` — schema-3 transports for the policies consent
 * session (`createV2Transport`, `createManifestTransport`,
 * `offlinePolicyFromManifest`).
 */
// oxlint-disable-next-line oxc/no-barrel-file -- Public subpath for session transports.
export {
	ConsentRequestError,
	createManifestTransport,
	createV2Transport,
	initFromManifest,
	lookupManifest,
	manifestAgeCell,
	offlinePolicyFromManifest,
	policyPacks,
	TEST_CONTEXT_HEADER,
	UnsupportedInitSchemaError,
	V2_ROUTES,
} from '@inth/sdk/session';
export type {
	FetchLike,
	ManifestTransportOptions,
	ManifestView,
	OfflineManifestOptions,
	PolicyPacksOptions,
	V2Transport,
	V2TransportOptions,
	V2View,
} from '@inth/sdk/session';
