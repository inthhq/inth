/**
 * Zero-dependency schema-3 wire constants, helpers and structural validators
 * for browser runtimes. Keeps `valibot` and its eager schema definitions out
 * of client bundles while preserving the exact wire invariants and defaults
 * defined in `@inth/sdk-schema/v3`.
 *
 * @packageDocumentation
 */

import {
	ACTIVITIES,
	ACTORS,
	ADAPTER_KINDS,
	ADAPTER_VERSION_PATTERN,
	APPEARANCE_RADIUS_MAX,
	APPEARANCE_RADIUS_MIN,
	BUTTON_EMPHASES,
	BUTTON_STYLES,
	FOOTER_STYLES,
	HEX_COLOR_PATTERN,
	OPTIONAL_PURPOSES,
	PURPOSES,
	REQUIREMENTS,
} from '@inth/policies/vocabulary';

import {
	CONSENT_BANNER_EDGES,
	CONSENT_CARD_POSITIONS,
	CONSENT_DRAWER_SIDES,
	CONSENT_EDGE_STYLES,
} from '../../shared/policy/policy-surface';
import { isV3AgeRange } from './age.model';
import type {
	V3AdapterRecord,
	V3CommandResult,
	V3CommandsResponse,
} from './commands.model';
import type {
	V3Adapter,
	V3Container,
	V3EnvelopeInputs,
	V3InitOutput,
	V3Policy,
	V3Presentation,
	V3Wording,
} from './init.model';
import type { V3Manifest, V3WordingRef } from './manifest.model';
import type {
	V3State,
	V3StateAdapterRecord,
	V3StateAdapters,
	V3StateResponse,
} from './state.model';
import type { V3WordingResponse } from './wording.model';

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

export type {
	V3Adapter,
	V3Appearance,
	V3Constraint,
	V3Container,
	V3Settings,
	V3EnvelopeInputs,
	V3InitOutput,
	V3InitQuery,
	V3Notice,
	V3Operation,
	V3Palette,
	V3Policy,
	V3Presentation,
	V3Resolution,
	V3Right,
	V3SignalBinding,
	V3Wording,
} from './init.model';
export type {
	V3Manifest,
	V3ManifestWordingOverrideSet,
	V3ManifestWordingOverrideValue,
	V3ManifestWordingValue,
	V3WordingRef,
} from './manifest.model';
export {
	expandManifestWording,
	lookupWordingLanguageCandidates,
	normalizeManifestWording,
	resolveManifestWordingLanguage,
} from './manifest-wording';
export type { V3WordingQuery, V3WordingResponse } from './wording.model';
export type {
	V3State,
	V3StateAdapterRecord,
	V3StateAdapters,
	V3StateRequest,
	V3StateResponse,
	V3StateRevisions,
} from './state.model';
export type {
	V3Action,
	V3Actor,
	V3AdapterRecord,
	V3CodeLabel,
	V3CommandBatch,
	V3CommandBatchExperiment,
	V3CommandKind,
	V3CommandResult,
	V3CommandTarget,
	V3CommandWording,
	V3CommandsResponse,
	V3Decision,
	V3Scope,
	V3Shown,
	V3ShownRevisions,
	V3WireCommand,
	V3WordingVariable,
} from './commands.model';
export type {
	V3ImpressionJourney,
	V3ImpressionRequest,
	V3ImpressionShown,
} from './impressions.model';

/** Route paths below the project URL for schema 3. */
export const V3_ROUTES = {
	commands: '/v1/consent/commands',
	impressions: '/v1/consent/impressions',
	init: '/v1/consent/init',
	manifest: '/v1/consent/manifest',
	state: '/v1/consent/state',
	wording: '/v1/consent/wording',
} as const;

/** The territory a fallback row stands for. */
export const V3_FALLBACK_TERRITORY = '*fallback';

/** No presentation entry for the place: a Card in the `start` corner. */
export const V3_DEFAULT_CONTAINER: Readonly<V3Container> = Object.freeze({
	position: 'start',
	type: 'card',
});

/** Maximum character length of `nativeInput` and `output` on a wire adapter record. */
export const V3_ADAPTER_RECORD_MAX_CHARS = 16_384;
/** Maximum number of adapter records on a single wire command. */
export const V3_COMMAND_MAX_ADAPTERS = 8;
export const V3_SHOWN_MAX_PENDING = 500;
export const V3_BATCH_MAX_COMMANDS = 20;
export const V3_BATCH_MAX_BYTES = 32 * 1024;
/** A larger `envelopeBody` fails the whole batch with `422 invalid_command`. */
export const V3_ENVELOPE_BODY_MAX_BYTES = 16 * 1024;
/** Longest experiment id or arm name carried on a command batch. */
export const V3_EXPERIMENT_MAX_CHARS = 128;
/** Maximum byte size of a `POST /v1/consent/impressions` body (4 KiB). */
export const V3_IMPRESSION_MAX_BYTES = 4 * 1024;

/** The state of a subject with no events. */
export const emptyV3State = function emptyV3State(): V3State {
	return {
		adapters: { device: [], 'known-person': [] },
		grants: [],
		notices: [],
		objections: [],
		pendingOptBackIns: [],
		refusals: [],
		revision: 'root',
		revisions: { device: 'root', 'known-person': 'root' },
		rights: [],
		signals: [],
	};
};

/** Whether an init body answers schema 3 (`schema: 3`). */
export const isV3InitBody = function isV3InitBody(input: unknown): boolean {
	return (
		typeof input === 'object' &&
		input !== null &&
		(input as { schema?: unknown }).schema === 3
	);
};

// ---------------------------------------------------------------------------
// Lightweight structural wire validators (no Valibot dependency)
// ---------------------------------------------------------------------------

const HASH_RE = /^[a-z][a-z-]*:[^\s:]+$/u;
const PERIOD_RE =
	/^P(?!$)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/u;
const INSTANT_RE =
	/^(?<y>\d{4})-(?<mo>\d{2})-(?<d>\d{2})T(?<h>\d{2}):(?<mi>\d{2}):(?<s>\d{2})(?:\.\d{1,9})?Z$/u;

const ADAPTER_KIND_SET: ReadonlySet<string> = new Set(ADAPTER_KINDS);
const PURPOSE_SET: ReadonlySet<string> = new Set(PURPOSES);
const ACTIVITY_SET: ReadonlySet<string> = new Set(ACTIVITIES);
const ACTOR_SET: ReadonlySet<string> = new Set(ACTORS);
const REQUIREMENT_SET: ReadonlySet<string> = new Set(REQUIREMENTS);
const RIGHT_PLACEMENT_SET: ReadonlySet<string> = new Set([
	'persistent-link',
	'settings',
	'first-layer',
]);
const RIGHT_SCOPE_SET: ReadonlySet<string> = new Set([
	'device',
	'known-person',
	'both',
]);
const NOTICE_PLACEMENT_SET: ReadonlySet<string> = new Set([
	'first-layer',
	'persistent-link',
]);
const SIGNAL_HANDLING_SET: ReadonlySet<string> = new Set([
	'honored',
	'required',
]);
const COVERAGE_STATUS_SET: ReadonlySet<string> = new Set([
	'active',
	'expired',
	'fallback',
	'unknown',
]);
const GPC_HANDLING_SET: ReadonlySet<string> = new Set([
	'ignored',
	'honored',
	'required',
]);
const FIRST_LAYER_FLOOR_SET: ReadonlySet<string> = new Set([
	'none',
	'notice',
	'choice',
]);
const VENDORS_DUTY_SET: ReadonlySet<string> = new Set([
	'none',
	'named',
	'choice',
]);
const SCOPE_SET: ReadonlySet<string> = new Set(['device', 'known-person']);
const GRANT_ACTOR_SET: ReadonlySet<string> = new Set([
	'subject',
	'guardian',
	'agent',
]);
const NOTICE_VIA_SET: ReadonlySet<string> = new Set([
	'acknowledged',
	'envelope',
]);
const SIGNAL_STATUS_SET: ReadonlySet<string> = new Set([
	'active',
	'opted-back-in',
	'clear',
]);
const AGE_SOURCE_SET: ReadonlySet<string> = new Set(['site', 'none', 'test']);
const PLACE_SOURCE_SET: ReadonlySet<string> = new Set(['cdn', 'test', 'none']);
const REGISTRATION_SET: ReadonlySet<string> = new Set([
	'known',
	'unknown',
	'none',
]);
const BRANDING_SET: ReadonlySet<string> = new Set([
	'inth',
	'c15t',
	'consent',
	'none',
]);
const EDGE_STYLE_SET: ReadonlySet<string> = new Set(CONSENT_EDGE_STYLES);
const CARD_POS_SET: ReadonlySet<string> = new Set(CONSENT_CARD_POSITIONS);
const BANNER_EDGE_SET: ReadonlySet<string> = new Set(CONSENT_BANNER_EDGES);
const DRAWER_SIDE_SET: ReadonlySet<string> = new Set(CONSENT_DRAWER_SIDES);
const OPTIONAL_PURPOSE_SET: ReadonlySet<string> = new Set(OPTIONAL_PURPOSES);
const VERIFICATION_SET: ReadonlySet<string> = new Set([
	'verified',
	'mismatch',
	'legacy',
	'unverifiable',
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
	typeof value === 'string' && value.length > 0;

const isHash = (value: unknown): value is string =>
	typeof value === 'string' && HASH_RE.test(value);

const isPeriod = (value: unknown): value is string =>
	typeof value === 'string' && PERIOD_RE.test(value);

const isStringRecord = (value: unknown): value is Record<string, string> =>
	isRecord(value) && Object.values(value).every((v) => typeof v === 'string');

const isInstant = function isInstant(value: unknown): value is string {
	if (typeof value !== 'string') {
		return false;
	}
	const g = INSTANT_RE.exec(value)?.groups;
	if (g === undefined) {
		return false;
	}
	const y = Number(g.y);
	const mo = Number(g.mo);
	const d = Number(g.d);
	const h = Number(g.h);
	const mi = Number(g.mi);
	const s = Number(g.s);
	const date = new Date(0);
	date.setUTCFullYear(y, mo - 1, d);
	date.setUTCHours(h, mi, s);
	return (
		date.getUTCMonth() === mo - 1 &&
		date.getUTCDate() === d &&
		date.getUTCHours() === h &&
		date.getUTCMinutes() === mi &&
		date.getUTCSeconds() === s
	);
};

const isNonNegInt = (value: unknown): value is number =>
	typeof value === 'number' && Number.isInteger(value) && value >= 0;

const wireError = (message: string): TypeError =>
	new TypeError(`Invalid schema-3 wire payload: ${message}`);

const isValidStateAdapterRecord = (
	value: unknown
): value is V3StateAdapterRecord =>
	isRecord(value) &&
	typeof value.kind === 'string' &&
	ADAPTER_KIND_SET.has(value.kind) &&
	typeof value.version === 'string' &&
	ADAPTER_VERSION_PATTERN.test(value.version) &&
	typeof value.output === 'string' &&
	(value.nativeInput === null || typeof value.nativeInput === 'string');

const isValidCommandAdapterRecord = (
	value: unknown
): value is V3AdapterRecord => {
	if (!isValidStateAdapterRecord(value)) {
		return false;
	}
	if (
		value.output.length > V3_ADAPTER_RECORD_MAX_CHARS ||
		(value.nativeInput !== null &&
			value.nativeInput.length > V3_ADAPTER_RECORD_MAX_CHARS)
	) {
		return false;
	}
	const keys = Object.keys(value);
	return keys.length === 4;
};

/** Validates stored command adapters without Valibot. */
export const isValidV3CommandAdapters = (
	input: unknown
): input is V3AdapterRecord[] =>
	Array.isArray(input) &&
	input.length <= V3_COMMAND_MAX_ADAPTERS &&
	input.every(isValidCommandAdapterRecord);

/** Validates stored state adapter buckets without Valibot. */
export const isValidV3StateAdapters = (
	input: unknown
): input is V3StateAdapters => {
	if (!isRecord(input)) {
		return false;
	}
	const { device } = input;
	const knownPerson = input['known-person'];
	if (
		device !== undefined &&
		(!Array.isArray(device) || !device.every(isValidStateAdapterRecord))
	) {
		return false;
	}
	if (
		knownPerson !== undefined &&
		(!Array.isArray(knownPerson) ||
			!knownPerson.every(isValidStateAdapterRecord))
	) {
		return false;
	}
	return true;
};

const normalizeStateAdapters = (input: unknown): V3StateAdapters => {
	if (input === undefined) {
		return { device: [], 'known-person': [] };
	}
	if (!isValidV3StateAdapters(input)) {
		throw wireError('state.adapters');
	}
	const rec = input as Record<string, unknown>;
	return {
		device: Array.isArray(rec.device)
			? (rec.device as V3StateAdapterRecord[])
			: [],
		'known-person': Array.isArray(rec['known-person'])
			? (rec['known-person'] as V3StateAdapterRecord[])
			: [],
	};
};

const isScope = (value: unknown): boolean =>
	typeof value === 'string' && SCOPE_SET.has(value);
const isPurpose = (value: unknown): boolean =>
	typeof value === 'string' && PURPOSE_SET.has(value);
const isActivity = (value: unknown): boolean =>
	typeof value === 'string' && ACTIVITY_SET.has(value);
const isStringArray = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((x) => typeof x === 'string');

const isValidGrantRow = (value: unknown): boolean =>
	isRecord(value) &&
	(value.activity === undefined || isActivity(value.activity)) &&
	typeof value.actor === 'string' &&
	GRANT_ACTOR_SET.has(value.actor) &&
	isInstant(value.at) &&
	typeof value.eventId === 'string' &&
	typeof value.legacy === 'boolean' &&
	typeof value.operation === 'string' &&
	isPurpose(value.purpose) &&
	isNonEmptyString(value.requestId) &&
	isScope(value.scope) &&
	isNonNegInt(value.seq);

const isValidNoticeRow = (value: unknown): boolean =>
	isRecord(value) &&
	isInstant(value.deliveredAt) &&
	isScope(value.scope) &&
	isHash(value.version) &&
	typeof value.via === 'string' &&
	NOTICE_VIA_SET.has(value.via);

const isValidObjectionRow = (value: unknown): boolean =>
	isRecord(value) &&
	isInstant(value.at) &&
	typeof value.eventId === 'string' &&
	isNonEmptyString(value.requestId) &&
	isScope(value.scope) &&
	isNonNegInt(value.seq) &&
	typeof value.target === 'string';

const isValidPendingOptBackInRow = (value: unknown): boolean =>
	isRecord(value) &&
	isInstant(value.expiresAt) &&
	typeof value.requestId === 'string' &&
	typeof value.right === 'string' &&
	isScope(value.scope);

const isValidRefusalRow = (value: unknown): boolean =>
	isRecord(value) &&
	(value.activity === undefined || isActivity(value.activity)) &&
	isInstant(value.at) &&
	typeof value.eventId === 'string' &&
	typeof value.migratedVendorDenial === 'boolean' &&
	typeof value.operation === 'string' &&
	isPurpose(value.purpose) &&
	isNonEmptyString(value.requestId) &&
	isScope(value.scope) &&
	isNonNegInt(value.seq);

const isValidRightRow = (value: unknown): boolean =>
	isRecord(value) &&
	typeof value.eventId === 'string' &&
	isInstant(value.exercisedAt) &&
	isNonEmptyString(value.requestId) &&
	typeof value.right === 'string' &&
	isScope(value.scope) &&
	isNonNegInt(value.seq);

const isValidSignalRow = (value: unknown): boolean =>
	isRecord(value) &&
	isActivity(value.activity) &&
	isInstant(value.firstSeenAt) &&
	(value.optedBackInAt === null || isInstant(value.optedBackInAt)) &&
	(value.optedBackInRevision === null ||
		isNonEmptyString(value.optedBackInRevision)) &&
	isNonEmptyString(value.requestId) &&
	typeof value.right === 'string' &&
	isScope(value.scope) &&
	isNonNegInt(value.seq) &&
	value.signal === 'gpc' &&
	typeof value.status === 'string' &&
	SIGNAL_STATUS_SET.has(value.status);

const STATE_ROW_VALIDATORS = [
	['grants', isValidGrantRow],
	['notices', isValidNoticeRow],
	['objections', isValidObjectionRow],
	['pendingOptBackIns', isValidPendingOptBackInRow],
	['refusals', isValidRefusalRow],
	['rights', isValidRightRow],
	['signals', isValidSignalRow],
] as const;

const normalizeWireSignalRow = (row: unknown): unknown => {
	if (!isRecord(row)) {
		return row;
	}
	const hasLegacy =
		Object.hasOwn(row, 'liftedAt') ||
		Object.hasOwn(row, 'liftedRevision') ||
		row.status === 'lifted';
	if (!hasLegacy) {
		return row;
	}
	const { liftedAt, liftedRevision, ...rest } = row;
	return {
		...rest,
		optedBackInAt:
			rest.optedBackInAt === undefined
				? (liftedAt ?? null)
				: rest.optedBackInAt,
		optedBackInRevision:
			rest.optedBackInRevision === undefined
				? (liftedRevision ?? null)
				: rest.optedBackInRevision,
		status: row.status === 'lifted' ? 'opted-back-in' : row.status,
	};
};

const normalizeWireState = (
	input: Record<string, unknown>
): Record<string, unknown> => {
	const hasLegacyPending =
		Object.hasOwn(input, 'pendingLifts') &&
		input.pendingOptBackIns === undefined;
	const rawSignals = Array.isArray(input.signals) ? input.signals : undefined;
	const hasLegacySignals =
		rawSignals?.some(
			(row) =>
				isRecord(row) &&
				(Object.hasOwn(row, 'liftedAt') ||
					Object.hasOwn(row, 'liftedRevision') ||
					row.status === 'lifted')
		) === true;
	if (!hasLegacyPending && !hasLegacySignals) {
		return input;
	}
	const { pendingLifts, ...rest } = input;
	const out: Record<string, unknown> = { ...rest };
	if (hasLegacyPending) {
		out.pendingOptBackIns = pendingLifts;
	}
	if (hasLegacySignals && rawSignals) {
		out.signals = rawSignals.map(normalizeWireSignalRow);
	}
	return out;
};

const parseState = function parseState(input: unknown): V3State {
	if (!isRecord(input)) {
		throw wireError('state');
	}
	const normalized = normalizeWireState(input);
	if (!isNonEmptyString(normalized.revision)) {
		throw wireError('state.revision');
	}
	if (
		!isRecord(normalized.revisions) ||
		!isNonEmptyString(normalized.revisions.device) ||
		!isNonEmptyString(normalized.revisions['known-person'])
	) {
		throw wireError('state.revisions');
	}
	for (const [key, check] of STATE_ROW_VALIDATORS) {
		const rows = normalized[key];
		if (!Array.isArray(rows) || !rows.every(check)) {
			throw wireError(`state.${key}`);
		}
	}
	return {
		...(normalized as unknown as V3State),
		adapters: normalizeStateAdapters(normalized.adapters),
	};
};

export const parseV3StateResponseWire = (input: unknown): V3StateResponse => {
	if (!isRecord(input)) {
		throw wireError('state response');
	}
	return { state: parseState(input.state) };
};

const parseCommandResult = (input: unknown): V3CommandResult => {
	if (!isRecord(input) || !isNonEmptyString(input.idempotencyKey)) {
		throw wireError('commands result');
	}
	if (input.status === 'refused') {
		if (typeof input.code !== 'string') {
			throw wireError('commands result.code');
		}
		return input as unknown as V3CommandResult;
	}
	if (
		(input.status === 'recorded' || input.status === 'replayed') &&
		typeof input.effective === 'boolean' &&
		typeof input.eventId === 'string' &&
		isNonEmptyString(input.resultingRevision) &&
		typeof input.verification === 'string' &&
		VERIFICATION_SET.has(input.verification) &&
		(input.receipt === undefined ||
			input.receipt === null ||
			typeof input.receipt === 'string') &&
		(input.verificationReason === undefined ||
			input.verificationReason === null ||
			typeof input.verificationReason === 'string')
	) {
		return input as unknown as V3CommandResult;
	}
	throw wireError('commands result.status');
};

export const parseV3CommandsResponseWire = (
	input: unknown
): V3CommandsResponse => {
	if (!isRecord(input) || !Array.isArray(input.results)) {
		throw wireError('commands response');
	}
	if (input.currentArtifact !== undefined && !isHash(input.currentArtifact)) {
		throw wireError('commands response.currentArtifact');
	}
	const results = input.results.map(parseCommandResult);
	const state = parseState(input.state);
	const out: V3CommandsResponse = { results, state };
	if (input.currentArtifact !== undefined) {
		out.currentArtifact = input.currentArtifact as string;
	}
	return out;
};

const isValidContainer = (value: unknown): value is V3Container => {
	if (!isRecord(value)) {
		return false;
	}
	switch (value.type) {
		case 'card':
			return (
				typeof value.position === 'string' && CARD_POS_SET.has(value.position)
			);
		case 'banner':
		case 'pill':
			return typeof value.edge === 'string' && BANNER_EDGE_SET.has(value.edge);
		case 'drawer':
			return typeof value.side === 'string' && DRAWER_SIDE_SET.has(value.side);
		default:
			return false;
	}
};

const normalizeAdaptersList = (value: unknown): V3Adapter[] => {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value)) {
		throw wireError('adapters');
	}
	for (const entry of value) {
		if (
			!isRecord(entry) ||
			typeof entry.kind !== 'string' ||
			!ADAPTER_KIND_SET.has(entry.kind) ||
			typeof entry.version !== 'string' ||
			(entry.options !== undefined && !isRecord(entry.options))
		) {
			throw wireError('adapter entry');
		}
	}
	return value as V3Adapter[];
};

const BUTTON_STYLE_SET: ReadonlySet<string> = new Set(BUTTON_STYLES);
const BUTTON_EMPHASIS_SET: ReadonlySet<string> = new Set(BUTTON_EMPHASES);
const FOOTER_STYLE_SET: ReadonlySet<string> = new Set(FOOTER_STYLES);
const FOOTER_ICON_SET: ReadonlySet<string> = new Set([
	'ca-privacy-options',
	'choicemark',
]);
const PALETTE_KEYS = [
	'border',
	'button',
	'surface',
	'text',
	'textMuted',
] as const;

const isHexColor = (value: unknown): boolean =>
	typeof value === 'string' && HEX_COLOR_PATTERN.test(value);

const isValidPalette = (value: unknown): boolean =>
	isRecord(value) && PALETTE_KEYS.every((key) => isHexColor(value[key]));

const isValidRadius = (value: unknown): boolean =>
	typeof value === 'number' &&
	Number.isInteger(value) &&
	value >= APPEARANCE_RADIUS_MIN &&
	value <= APPEARANCE_RADIUS_MAX;

const isOptionalEnum = (
	value: unknown,
	allowed: ReadonlySet<string>
): boolean =>
	value === undefined || (typeof value === 'string' && allowed.has(value));

const isValidAppearance = (value: unknown): boolean =>
	isRecord(value) &&
	(value.buttonRadius === undefined || isValidRadius(value.buttonRadius)) &&
	(value.buttonStyle === undefined ||
		(typeof value.buttonStyle === 'string' &&
			BUTTON_STYLE_SET.has(value.buttonStyle))) &&
	(value.dark === undefined || isValidPalette(value.dark)) &&
	(value.emphasis === undefined ||
		(typeof value.emphasis === 'string' &&
			BUTTON_EMPHASIS_SET.has(value.emphasis))) &&
	(value.footer === undefined ||
		(typeof value.footer === 'string' && FOOTER_STYLE_SET.has(value.footer))) &&
	isOptionalEnum(value.footerIcon, FOOTER_ICON_SET) &&
	(value.light === undefined || isValidPalette(value.light)) &&
	(value.radius === undefined || isValidRadius(value.radius));

const parsePresentation = (input: unknown): V3Presentation => {
	if (
		!isRecord(input) ||
		typeof input.close !== 'boolean' ||
		!isValidContainer(input.container) ||
		typeof input.edgeStyle !== 'string' ||
		!EDGE_STYLE_SET.has(input.edgeStyle) ||
		(input.appearance !== undefined && !isValidAppearance(input.appearance))
	) {
		throw wireError('policy.presentation');
	}
	if (input.block !== undefined && typeof input.block !== 'boolean') {
		throw wireError('policy.presentation.block');
	}
	let preselected: V3Presentation['preselected'] = [];
	if (input.preselected !== undefined) {
		if (!Array.isArray(input.preselected)) {
			throw wireError('policy.presentation.preselected');
		}
		const seen = new Set<string>();
		for (const item of input.preselected) {
			if (
				typeof item !== 'string' ||
				!OPTIONAL_PURPOSE_SET.has(item) ||
				seen.has(item)
			) {
				throw wireError('policy.presentation.preselected');
			}
			seen.add(item);
		}
		preselected = input.preselected as V3Presentation['preselected'];
	}
	return {
		...(input as unknown as V3Presentation),
		block: (input.block as boolean | undefined) ?? false,
		preselected,
	};
};

const isValidOperation = (value: unknown): boolean =>
	isRecord(value) &&
	isNonEmptyString(value.id) &&
	isPurpose(value.purpose) &&
	typeof value.synthetic === 'boolean' &&
	(value.alsoServes === undefined ||
		(Array.isArray(value.alsoServes) && value.alsoServes.every(isPurpose))) &&
	(value.requires === undefined || isStringArray(value.requires)) &&
	(value.service === undefined ||
		value.service === null ||
		typeof value.service === 'string') &&
	(value.vendor === undefined ||
		value.vendor === null ||
		typeof value.vendor === 'string');

const isValidConstraint = (value: unknown): boolean =>
	isRecord(value) &&
	isActivity(value.activity) &&
	typeof value.grantBy === 'string' &&
	ACTOR_SET.has(value.grantBy) &&
	typeof value.operation === 'string' &&
	typeof value.pack === 'string' &&
	isPurpose(value.purpose) &&
	typeof value.requirement === 'string' &&
	REQUIREMENT_SET.has(value.requirement) &&
	typeof value.separate === 'boolean' &&
	isStringArray(value.sources);

const isValidRightTarget = (value: unknown): boolean =>
	isRecord(value) &&
	isActivity(value.activity) &&
	typeof value.operation === 'string' &&
	isPurpose(value.purpose);

const isValidRight = (value: unknown): boolean =>
	isRecord(value) &&
	Array.isArray(value.activities) &&
	value.activities.every(isActivity) &&
	(value.agentPermissionMayBeRequired === undefined ||
		typeof value.agentPermissionMayBeRequired === 'boolean') &&
	(value.alternativeGroup === undefined ||
		typeof value.alternativeGroup === 'string') &&
	(value.icon === undefined || value.icon === 'ca-privacy-options') &&
	isNonEmptyString(value.id) &&
	typeof value.pack === 'string' &&
	Array.isArray(value.placement) &&
	value.placement.every(
		(p) => typeof p === 'string' && RIGHT_PLACEMENT_SET.has(p)
	) &&
	typeof value.scope === 'string' &&
	RIGHT_SCOPE_SET.has(value.scope) &&
	Array.isArray(value.targets) &&
	value.targets.every(isValidRightTarget) &&
	isStringRecord(value.titles) &&
	(value.twoStepOptBackIn === undefined ||
		typeof value.twoStepOptBackIn === 'boolean');

const isValidNotice = (value: unknown): boolean =>
	isRecord(value) &&
	typeof value.id === 'string' &&
	isStringArray(value.operations) &&
	typeof value.placement === 'string' &&
	NOTICE_PLACEMENT_SET.has(value.placement) &&
	isScope(value.scope) &&
	isHash(value.version);

const isValidSignalBinding = (value: unknown): boolean =>
	isRecord(value) &&
	isActivity(value.activity) &&
	typeof value.handling === 'string' &&
	SIGNAL_HANDLING_SET.has(value.handling) &&
	typeof value.right === 'string' &&
	value.signal === 'gpc';

const isValidCoverage = (value: unknown): boolean =>
	isRecord(value) &&
	typeof value.status === 'string' &&
	COVERAGE_STATUS_SET.has(value.status) &&
	(value.territory === null || typeof value.territory === 'string') &&
	(value.entry === undefined ||
		(isRecord(value.entry) &&
			isInstant(value.entry.from) &&
			(value.entry.until === undefined || isInstant(value.entry.until))));

const isOptionalPeriods = (value: unknown): boolean =>
	value === undefined || (Array.isArray(value) && value.every(isPeriod));

const isOptionalBool = (value: unknown): boolean =>
	value === undefined || typeof value === 'boolean';

const ALLOWED_FORBIDDEN_SET: ReadonlySet<string> = new Set([
	'forbidden',
	'allowed',
]);
const NOTHING_REFUSE_SET: ReadonlySet<string> = new Set(['nothing', 'refuse']);
const OBJECTION_PLACEMENT_SET: ReadonlySet<string> = new Set([
	'settings',
	'first-layer',
]);
const AGENTS_GRANT_SET: ReadonlySet<string> = new Set([
	'needs-person',
	'allowed',
]);
const RECORD_LANG_SET: ReadonlySet<string> = new Set(['required', 'optional']);
const FORBIDDEN_FIELDS_SET: ReadonlySet<string> = new Set([
	'ipAddress',
	'userAgent',
]);

const isValidSettingsCore = (d: Record<string, unknown>): boolean =>
	isOptionalEnum(d.agentsGrant, AGENTS_GRANT_SET) &&
	isOptionalPeriods(d.consentMax) &&
	isOptionalBool(d.equalProminence) &&
	isOptionalEnum(d.firstLayerFloor, FIRST_LAYER_FLOOR_SET) &&
	(d.languageDefault === undefined || typeof d.languageDefault === 'string') &&
	(d.languagesOffer === undefined || isStringArray(d.languagesOffer)) &&
	isOptionalBool(d.noticeAtCollection) &&
	isOptionalPeriods(d.noticeRepeat) &&
	isOptionalEnum(d.objectionPlacement, OBJECTION_PLACEMENT_SET) &&
	isOptionalEnum(d.onClose, NOTHING_REFUSE_SET) &&
	isOptionalEnum(d.onContinue, NOTHING_REFUSE_SET);

const isValidSettingsExtra = (d: Record<string, unknown>): boolean =>
	isOptionalEnum(d.pageBlocking, ALLOWED_FORBIDDEN_SET) &&
	isOptionalEnum(d.preselected, ALLOWED_FORBIDDEN_SET) &&
	isOptionalEnum(d.recordLanguage, RECORD_LANG_SET) &&
	isOptionalPeriods(d.recordRetentionMax) &&
	isOptionalPeriods(d.recordRetentionMin) &&
	isOptionalPeriods(d.refusalMin) &&
	isOptionalBool(d.rejectOnFirstLayer) &&
	isOptionalBool(d.signalStatus) &&
	(d.unknownAgeAs === undefined || isNonNegInt(d.unknownAgeAs)) &&
	isOptionalEnum(d.vendors, VENDORS_DUTY_SET);

const isValidSettingsCollections = (d: Record<string, unknown>): boolean =>
	(d.gpc === undefined ||
		(Array.isArray(d.gpc) &&
			d.gpc.every(
				(g) =>
					isRecord(g) &&
					isActivity(g.activity) &&
					typeof g.handling === 'string' &&
					GPC_HANDLING_SET.has(g.handling)
			))) &&
	(d.invalidateGrantsBefore === undefined ||
		(isRecord(d.invalidateGrantsBefore) &&
			Object.entries(d.invalidateGrantsBefore).every(
				([k, val]) => isPurpose(k) && isInstant(val)
			))) &&
	(d.recordFieldsForbidden === undefined ||
		(Array.isArray(d.recordFieldsForbidden) &&
			d.recordFieldsForbidden.every(
				(f) => typeof f === 'string' && FORBIDDEN_FIELDS_SET.has(f)
			)));

const isValidSettings = (value: unknown): boolean =>
	isRecord(value) &&
	isValidSettingsCore(value) &&
	isValidSettingsExtra(value) &&
	isValidSettingsCollections(value);

const normalizeWirePolicy = (
	input: Record<string, unknown>
): Record<string, unknown> => {
	const hasLegacyDuties =
		Object.hasOwn(input, 'duties') && input.settings === undefined;
	const hasLegacyConstraints =
		Array.isArray(input.constraints) &&
		input.constraints.some(
			(c) => isRecord(c) && c.requirement === 'objectable'
		);
	const hasLegacyRights =
		Array.isArray(input.rights) &&
		input.rights.some((r) => isRecord(r) && Object.hasOwn(r, 'twoStepLift'));
	const hasLegacyOperations =
		Array.isArray(input.operations) &&
		input.operations.some(
			(op) =>
				isRecord(op) &&
				Array.isArray(op.requires) &&
				op.requires.includes('two-step-lift')
		);
	if (
		!hasLegacyDuties &&
		!hasLegacyConstraints &&
		!hasLegacyRights &&
		!hasLegacyOperations
	) {
		return input;
	}
	const { duties, ...rest } = input;
	const out: Record<string, unknown> = { ...rest };
	if (hasLegacyDuties) {
		out.settings = duties;
	}
	if (hasLegacyOperations && Array.isArray(input.operations)) {
		out.operations = input.operations.map((op) => {
			if (
				!isRecord(op) ||
				!Array.isArray(op.requires) ||
				!op.requires.includes('two-step-lift')
			) {
				return op;
			}
			return {
				...op,
				requires: op.requires.map((r) =>
					r === 'two-step-lift' ? 'two-step-opt-back-in' : r
				),
			};
		});
	}
	if (hasLegacyConstraints && Array.isArray(input.constraints)) {
		out.constraints = input.constraints.map((c) =>
			isRecord(c) && c.requirement === 'objectable'
				? { ...c, requirement: 'can-object' }
				: c
		);
	}
	if (hasLegacyRights && Array.isArray(input.rights)) {
		out.rights = input.rights.map((r) => {
			if (!isRecord(r) || !Object.hasOwn(r, 'twoStepLift')) {
				return r;
			}
			const { twoStepLift, ...restRight } = r;
			return Object.hasOwn(restRight, 'twoStepOptBackIn')
				? restRight
				: { ...restRight, twoStepOptBackIn: twoStepLift };
		});
	}
	return out;
};

const parsePolicy = (input: unknown): V3Policy => {
	if (!isRecord(input)) {
		throw wireError('policy');
	}
	const normalized = normalizeWirePolicy(input);
	if (
		!isHash(normalized.hash) ||
		!Array.isArray(normalized.constraints) ||
		!normalized.constraints.every(isValidConstraint) ||
		!isValidCoverage(normalized.coverage) ||
		!isValidSettings(normalized.settings) ||
		!Array.isArray(normalized.notices) ||
		!normalized.notices.every(isValidNotice) ||
		!Array.isArray(normalized.operations) ||
		!normalized.operations.every(isValidOperation) ||
		!Array.isArray(normalized.rights) ||
		!normalized.rights.every(isValidRight) ||
		!Array.isArray(normalized.signals) ||
		!normalized.signals.every(isValidSignalBinding)
	) {
		throw wireError('policy');
	}
	if (normalized.templateSet !== undefined && !isHash(normalized.templateSet)) {
		throw wireError('policy.templateSet');
	}
	return {
		...(normalized as unknown as V3Policy),
		adapters: normalizeAdaptersList(normalized.adapters),
		presentation: parsePresentation(normalized.presentation),
	};
};

const isValidServiceInput = (value: unknown): boolean =>
	isRecord(value) &&
	typeof value.id === 'string' &&
	isStringArray(value.operations) &&
	isPurpose(value.purpose) &&
	isRecord(value.vendor) &&
	typeof value.vendor.id === 'string' &&
	typeof value.vendor.name === 'string' &&
	(value.vendor.legalName === undefined ||
		typeof value.vendor.legalName === 'string') &&
	(value.vendor.privacyPolicyUrl === undefined ||
		typeof value.vendor.privacyPolicyUrl === 'string');

const parseEnvelopeInputs = (input: unknown): V3EnvelopeInputs => {
	if (!isRecord(input)) {
		throw wireError('envelopeInputs');
	}
	if (
		input.agentOptOutRequiresSignedPermission !== undefined &&
		typeof input.agentOptOutRequiresSignedPermission !== 'boolean'
	) {
		throw wireError('envelopeInputs.agentOptOutRequiresSignedPermission');
	}
	if (input.legalLinks !== undefined && !isStringRecord(input.legalLinks)) {
		throw wireError('envelopeInputs.legalLinks');
	}
	if (input.reaskAfter !== undefined && !isPeriod(input.reaskAfter)) {
		throw wireError('envelopeInputs.reaskAfter');
	}
	if (
		input.services !== undefined &&
		(!Array.isArray(input.services) ||
			!input.services.every(isValidServiceInput))
	) {
		throw wireError('envelopeInputs.services');
	}
	return {
		...(input as unknown as V3EnvelopeInputs),
		adapters: normalizeAdaptersList(input.adapters),
		agentOptOutRequiresSignedPermission:
			(input.agentOptOutRequiresSignedPermission as boolean | undefined) ??
			false,
		legalLinks: (input.legalLinks as Record<string, string> | undefined) ?? {},
		services:
			(input.services as V3EnvelopeInputs['services'] | undefined) ?? [],
	};
};

const parseArtifact = (input: unknown): V3InitOutput['artifact'] => {
	if (
		!isRecord(input) ||
		!isHash(input.config) ||
		!isHash(input.digest) ||
		typeof input.engine !== 'string' ||
		!isHash(input.release) ||
		(input.registration !== null && !isHash(input.registration))
	) {
		throw wireError('artifact');
	}
	return input as unknown as V3InitOutput['artifact'];
};

const isValidWordingSlot = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.length === 4 &&
	typeof value[0] === 'string' &&
	typeof value[1] === 'string' &&
	typeof value[2] === 'boolean' &&
	typeof value[3] === 'string';

const LEGACY_WORDING_SLOT_MAP: Readonly<Record<string, string>> = {
	'confirm.lift': 'confirm.opt-back-in',
	'confirm.lift.description': 'confirm.opt-back-in.description',
	'confirm.lift.yes': 'confirm.opt-back-in.yes',
	'control.lift': 'control.opt-back-in',
};

const normalizeWireWordingSlots = (
	slots: readonly V3Wording['slots'][number][]
): V3Wording['slots'] => {
	if (!slots.some(([name]) => Object.hasOwn(LEGACY_WORDING_SLOT_MAP, name))) {
		return [...slots];
	}
	const seen = new Set(slots.map(([name]) => name));
	return slots.map(([name, text, locked, language]) => {
		const mapped = Object.hasOwn(LEGACY_WORDING_SLOT_MAP, name)
			? LEGACY_WORDING_SLOT_MAP[name]
			: undefined;
		if (mapped !== undefined && !seen.has(mapped)) {
			seen.add(mapped);
			return [mapped, text, locked, language];
		}
		return [name, text, locked, language];
	});
};

export const parseV3WordingWire = (input: unknown): V3WordingResponse => {
	if (
		!isRecord(input) ||
		typeof input.default !== 'string' ||
		typeof input.language !== 'string' ||
		!isStringArray(input.offer) ||
		!Array.isArray(input.slots) ||
		!input.slots.every(isValidWordingSlot) ||
		!isHash(input.templateSet)
	) {
		throw wireError('wording');
	}
	if (
		input.placeholders !== undefined &&
		(!isRecord(input.placeholders) ||
			!Object.values(input.placeholders).every(isStringArray))
	) {
		throw wireError('wording.placeholders');
	}
	const raw = input as unknown as V3Wording;
	return {
		...raw,
		placeholders:
			(input.placeholders as Record<string, string[]> | undefined) ?? {},
		slots: normalizeWireWordingSlots(raw.slots),
	};
};

const isValidAgeInput = (value: unknown): boolean => {
	if (value === 'unknown') {
		return true;
	}
	if (!isRecord(value)) {
		return false;
	}
	const { atLeast, below } = value;
	if (atLeast === undefined && below === undefined) {
		return true;
	}
	return isV3AgeRange(value);
};

const isValidResolution = (value: unknown): boolean =>
	isRecord(value) &&
	isRecord(value.age) &&
	isValidAgeInput(value.age.input) &&
	typeof value.age.source === 'string' &&
	AGE_SOURCE_SET.has(value.age.source) &&
	isInstant(value.at) &&
	isStringArray(value.packs) &&
	isRecord(value.place) &&
	typeof value.place.source === 'string' &&
	PLACE_SOURCE_SET.has(value.place.source) &&
	(value.place.territory === null ||
		typeof value.place.territory === 'string') &&
	typeof value.registration === 'string' &&
	REGISTRATION_SET.has(value.registration);

const isValidUnclaimed = (value: unknown): boolean =>
	isRecord(value) && isInstant(value.expiresAt);

const isValidBranding = (value: unknown): boolean =>
	value === undefined || (typeof value === 'string' && BRANDING_SET.has(value));

export const parseV3InitOutputWire = (input: unknown): V3InitOutput => {
	if (
		!isRecord(input) ||
		input.schema !== 3 ||
		!Array.isArray(input.ageBounds) ||
		!input.ageBounds.every(isNonNegInt) ||
		!isValidResolution(input.resolution) ||
		!isInstant(input.serverTime)
	) {
		throw wireError('init');
	}
	if (
		input.validUntil !== undefined &&
		input.validUntil !== null &&
		!isInstant(input.validUntil)
	) {
		throw wireError('init.validUntil');
	}
	if (!isValidBranding(input.branding)) {
		throw wireError('init.branding');
	}
	if (input.unclaimed !== undefined && !isValidUnclaimed(input.unclaimed)) {
		throw wireError('init.unclaimed');
	}
	return {
		...(input as unknown as V3InitOutput),
		artifact: parseArtifact(input.artifact),
		envelopeInputs: parseEnvelopeInputs(input.envelopeInputs),
		policy: parsePolicy(input.policy),
		wording: parseV3WordingWire(input.wording),
	};
};

const isValidWordingPlaceholderMap = (value: unknown): boolean =>
	isRecord(value) && Object.values(value).every(isStringArray);

const isValidWordingLanguagePlaceholders = (value: unknown): boolean =>
	isRecord(value) &&
	Object.entries(value).every(
		([lang, map]) => isNonEmptyString(lang) && isValidWordingPlaceholderMap(map)
	);

const isValidManifestWordingValue = (value: unknown): boolean =>
	value === null ||
	typeof value === 'string' ||
	(Array.isArray(value) &&
		value.length === 2 &&
		typeof value[0] === 'string' &&
		isNonEmptyString(value[1]));

const isValidManifestWordingOverrideValue = (value: unknown): boolean =>
	value === null ||
	typeof value === 'string' ||
	(Array.isArray(value) &&
		value.length === 3 &&
		typeof value[0] === 'string' &&
		typeof value[1] === 'boolean' &&
		isNonEmptyString(value[2]));

const isValidManifestWordingOverrideSet = (value: unknown): boolean =>
	isRecord(value) &&
	isRecord(value.languages) &&
	Object.entries(value.languages).every(
		([lang, slots]) =>
			isNonEmptyString(lang) &&
			isRecord(slots) &&
			Object.entries(slots).every(
				([slotId, entry]) =>
					isNonEmptyString(slotId) && isValidManifestWordingOverrideValue(entry)
			)
	) &&
	(value.placeholders === undefined ||
		isValidWordingPlaceholderMap(value.placeholders)) &&
	(value.languagePlaceholders === undefined ||
		isValidWordingLanguagePlaceholders(value.languagePlaceholders));

const validateInlineWordingTables = (input: Record<string, unknown>): void => {
	const hasSlots = input.slots !== undefined;
	const hasLanguages = input.languages !== undefined;
	if (hasSlots !== hasLanguages) {
		throw wireError('manifest.wording');
	}
	if (!hasSlots) {
		return;
	}
	if (
		!Array.isArray(input.slots) ||
		!input.slots.every(isNonEmptyString) ||
		!isRecord(input.languages)
	) {
		throw wireError('manifest.wording');
	}
	const slotCount = input.slots.length;
	for (const [lang, values] of Object.entries(input.languages)) {
		if (
			!isNonEmptyString(lang) ||
			!Array.isArray(values) ||
			values.length !== slotCount ||
			!values.every(isValidManifestWordingValue)
		) {
			throw wireError('manifest.wording.languages');
		}
	}
};

const validateOptionalInlineWordingMeta = (
	input: Record<string, unknown>
): void => {
	if (
		input.locked !== undefined &&
		(!Array.isArray(input.locked) || !input.locked.every(isNonEmptyString))
	) {
		throw wireError('manifest.wording.locked');
	}
	if (
		input.placeholders !== undefined &&
		!isValidWordingPlaceholderMap(input.placeholders)
	) {
		throw wireError('manifest.wording.placeholders');
	}
	if (
		input.languagePlaceholders !== undefined &&
		!isValidWordingLanguagePlaceholders(input.languagePlaceholders)
	) {
		throw wireError('manifest.wording.languagePlaceholders');
	}
	if (
		input.overrides !== undefined &&
		(!isRecord(input.overrides) ||
			!Object.entries(input.overrides).every(
				([setHash, overrideSet]) =>
					isHash(setHash) && isValidManifestWordingOverrideSet(overrideSet)
			))
	) {
		throw wireError('manifest.wording.overrides');
	}
};

const parseWordingRef = (input: unknown): V3WordingRef => {
	if (
		!isRecord(input) ||
		!isNonEmptyString(input.default) ||
		!Array.isArray(input.offer) ||
		!input.offer.every(isNonEmptyString) ||
		!isHash(input.templateSet)
	) {
		throw wireError('manifest.wording');
	}
	validateInlineWordingTables(input);
	validateOptionalInlineWordingMeta(input);
	return input as unknown as V3WordingRef;
};

const isValidTerritoryEntry = (value: unknown): boolean =>
	isRecord(value) &&
	(value.parent === undefined || typeof value.parent === 'string') &&
	(value.split === undefined || typeof value.split === 'boolean');

const isValidManifestTableRow = (row: unknown): boolean =>
	Array.isArray(row) &&
	row.length === 3 &&
	typeof row[0] === 'string' &&
	typeof row[1] === 'string' &&
	isHash(row[2]);

export const parseV3ManifestWire = (input: unknown): V3Manifest => {
	if (
		!isRecord(input) ||
		input.schema !== 3 ||
		!Array.isArray(input.ageBounds) ||
		!input.ageBounds.every(isNonNegInt) ||
		!isInstant(input.issuedAt) ||
		(input.validUntil !== null && !isInstant(input.validUntil)) ||
		!isRecord(input.policies) ||
		!Array.isArray(input.table) ||
		!isRecord(input.territories) ||
		!Object.values(input.territories).every(isValidTerritoryEntry)
	) {
		throw wireError('manifest');
	}
	if (!isValidBranding(input.branding)) {
		throw wireError('manifest.branding');
	}
	if (input.unclaimed !== undefined && !isValidUnclaimed(input.unclaimed)) {
		throw wireError('manifest.unclaimed');
	}
	const policies: Record<string, V3Policy> = {};
	for (const [key, value] of Object.entries(input.policies)) {
		if (!isHash(key)) {
			throw wireError('manifest.policies key');
		}
		policies[key] = parsePolicy(value);
	}
	for (const row of input.table) {
		if (!isValidManifestTableRow(row)) {
			throw wireError('manifest.table row');
		}
	}
	return {
		...(input as unknown as V3Manifest),
		artifact: parseArtifact(input.artifact),
		envelopeInputs: parseEnvelopeInputs(input.envelopeInputs),
		policies,
		wording: parseWordingRef(input.wording),
	};
};
