/**
 * Schemas for schema 3 of the consent routes: `/v1/consent/init`,
 * `/v1/consent/manifest`, `/v1/consent/wording`, `/v1/consent/state`,
 * `/v1/consent/commands` and `/v1/consent/impressions`.
 *
 * @packageDocumentation
 */

export {
	type V3AgeInput,
	type V3AgeRange,
	V3_AGE_MAX,
	ageRangeFromLegacyBand,
	ageRangeOf,
	encodeAgeParam,
	isV3AgeRange,
	parseAgeParam,
} from './age.model';

export {
	V3_ROUTES,
	v3AdapterKindSchema,
	v3AgeInputSchema,
	v3AgeParamSchema,
	v3ConfirmedRevisionSchema,
	v3HashSchema,
	v3InstantSchema,
	v3PeriodSchema,
} from './common.model';

export {
	type V3Adapter,
	type V3Appearance,
	type V3Constraint,
	type V3Container,
	type V3Settings,
	type V3EnvelopeInputs,
	type V3InitOutput,
	type V3InitQuery,
	type V3Notice,
	type V3Operation,
	type V3Palette,
	type V3Policy,
	type V3Presentation,
	type V3Resolution,
	type V3Right,
	type V3SignalBinding,
	type V3Wording,
	V3_DEFAULT_CONTAINER,
	isV3InitBody,
	parseV3InitOutput,
	safeParseV3InitOutput,
	v3AdapterSchema,
	v3AppearanceSchema,
	v3ContainerSchema,
	v3HexColorSchema,
	v3InitOutputSchema,
	v3PaletteSchema,
	v3PolicySchema,
	v3PresentationSchema,
} from './init.model';

export {
	type V3Manifest,
	type V3ManifestWordingOverrideSet,
	type V3ManifestWordingOverrideValue,
	type V3ManifestWordingValue,
	type V3WordingRef,
	V3_FALLBACK_TERRITORY,
	parseV3Manifest,
	v3ManifestSchema,
	v3ManifestWordingOverrideSetSchema,
	v3ManifestWordingOverrideValueSchema,
	v3ManifestWordingValueSchema,
	v3WordingRefSchema,
} from './manifest.model';

export {
	type NormalizeManifestWordingInput,
	expandManifestWording,
	lookupWordingLanguageCandidates,
	normalizeManifestWording,
	resolveManifestWordingLanguage,
} from './manifest-wording';

export {
	type V3WordingQuery,
	type V3WordingResponse,
	parseV3Wording,
	safeParseV3Wording,
	v3WordingQuerySchema,
	v3WordingResponseSchema,
} from './wording.model';

export {
	type V3State,
	type V3StateAdapterRecord,
	type V3StateAdapters,
	type V3StateRequest,
	type V3StateResponse,
	type V3StateRevisions,
	emptyV3State,
	parseV3StateResponse,
	safeParseV3StateAdapters,
	v3StateAdapterRecordSchema,
	v3StateAdaptersSchema,
	v3StateResponseSchema,
	v3StateRevisionsSchema,
	v3StateSchema,
} from './state.model';

export {
	type V3Action,
	type V3Actor,
	type V3AdapterRecord,
	type V3CodeLabel,
	type V3CommandBatch,
	type V3CommandBatchExperiment,
	type V3CommandKind,
	type V3CommandResult,
	type V3CommandTarget,
	type V3CommandWording,
	type V3CommandsResponse,
	type V3Decision,
	type V3Scope,
	type V3Shown,
	type V3ShownRevisions,
	type V3WireCommand,
	type V3WordingVariable,
	V3_ADAPTER_RECORD_MAX_CHARS,
	V3_BATCH_MAX_BYTES,
	V3_BATCH_MAX_COMMANDS,
	V3_COMMAND_MAX_ADAPTERS,
	V3_ENVELOPE_BODY_MAX_BYTES,
	V3_EXPERIMENT_MAX_CHARS,
	V3_SHOWN_MAX_PENDING,
	parseV3CommandBatch,
	parseV3CommandsResponse,
	safeParseV3CommandAdapters,
	v3AdapterRecordSchema,
	v3CommandAdaptersSchema,
	v3CommandBatchExperimentSchema,
	v3CommandBatchSchema,
	v3CommandResultSchema,
	v3CommandsResponseSchema,
	v3ShownRevisionsSchema,
	v3ShownSchema,
	v3WireCommandSchema,
} from './commands.model';

export {
	type V3ImpressionJourney,
	type V3ImpressionRequest,
	type V3ImpressionShown,
	V3_IMPRESSION_MAX_BYTES,
	parseV3ImpressionRequest,
	safeParseV3ImpressionRequest,
	v3ImpressionJourneySchema,
	v3ImpressionRequestSchema,
	v3ImpressionShownSchema,
} from './impressions.model';
