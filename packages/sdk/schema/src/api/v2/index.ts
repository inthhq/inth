/**
 * Schemas for contract 2 of the consent routes: `/v1/consent/init` with
 * `sem=2.0`, `/v1/consent/state` and `/v1/consent/commands` (api.md §§3–4).
 *
 * @packageDocumentation
 */

export {
	type V2AgeInput,
	type V2AgeRange,
	V2_AGE_MAX,
	ageRangeFromLegacyBand,
	ageRangeOf,
	encodeAgeParam,
	isV2AgeRange,
	parseAgeParam,
} from './age.model';

export {
	type V2Context,
	v2ContextSchema,
	v2HashSchema,
	v2InstantSchema,
	v2PeriodSchema,
} from './common.model';

export {
	type V2Constraint,
	type V2Container,
	type V2Duties,
	type V2EnvelopeInputs,
	type V2InitOutput,
	type V2InitQuery,
	type V2Notice,
	type V2Operation,
	type V2Policy,
	type V2Resolution,
	type V2Right,
	type V2SignalBinding,
	type V2Wording,
	V2_DEFAULT_CONTAINER,
	V2_SEMANTICS,
	isV2InitBody,
	parseV2InitOutput,
	safeParseV2InitOutput,
	v2ContainerSchema,
	v2InitOutputSchema,
	v2PolicySchema,
} from './init.model';

export {
	type V2ContextResponse,
	type V2Manifest,
	V2_FALLBACK_TERRITORY,
	parseV2ContextResponse,
	parseV2Manifest,
	v2ContextResponseSchema,
	v2ManifestSchema,
} from './manifest.model';

export {
	type V2State,
	type V2StateRequest,
	type V2StateResponse,
	emptyV2State,
	parseV2StateResponse,
	v2StateResponseSchema,
	v2StateSchema,
} from './state.model';

export {
	type V2Action,
	type V2Actor,
	type V2AdapterRecord,
	type V2CodeLabel,
	type V2CommandBatch,
	type V2CommandKind,
	type V2CommandResult,
	type V2CommandTarget,
	type V2CommandWording,
	type V2CommandsResponse,
	type V2Decision,
	type V2Scope,
	type V2WireCommand,
	type V2WordingVariable,
	V2_BATCH_MAX_BYTES,
	V2_BATCH_MAX_COMMANDS,
	V2_ENVELOPE_BODY_MAX_BYTES,
	parseV2CommandsResponse,
	v2CommandResultSchema,
	v2CommandsResponseSchema,
} from './commands.model';
