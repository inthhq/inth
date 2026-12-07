/**
 * Vocabulary constants, id helpers and age cells (spec §2, §10.1, §10.2).
 */

import type {
	Activity,
	Actor,
	AdapterKind,
	AgeInput,
	BannerEdge,
	ButtonEmphasis,
	ButtonStyle,
	CardPosition,
	Container,
	DataCategory,
	DrawerSide,
	EdgeStyle,
	FooterStyle,
	Id,
	OperationKey,
	OptionalPurpose,
	Purpose,
	Requirement,
} from './types';

export const ENGINE_VERSION = '0.0.0+e1';

export const PURPOSES: readonly Purpose[] = [
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
];

export const OPTIONAL_PURPOSES: readonly OptionalPurpose[] = [
	'functionality',
	'experience',
	'analytics',
	'marketing',
];

export const ACTIVITIES: readonly Activity[] = [
	'device-access',
	'processing',
	'sale',
	'share',
	'targeted-ads',
	'profiling',
	'sensitive-use',
];

export const REQUIREMENTS: readonly Requirement[] = [
	'exempt',
	'notice',
	'can-object',
	'opt-out',
	'consent',
	'prohibited',
];

export const ACTORS: readonly Actor[] = ['person', 'guardian', 'self'];

export const ADAPTER_KINDS: readonly AdapterKind[] = [
	'google-consent-mode',
	'iab-gpp',
	'iab-tcf',
];

/**
 * An adapter record's version: a short token (`1`, `2.2`). Stored on events
 * and state that outlive erasure, so it is never free text.
 */
export const ADAPTER_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,32}$/u;

export const DATA_CATEGORIES: readonly DataCategory[] = [
	'standard',
	'sensitive',
	'health',
	'precise-location',
	'biometric',
];

export const SIGNAL_GPC = 'gpc';

/** Container values, as the SDK's layout resolver takes them. */
export const CARD_POSITIONS: readonly CardPosition[] = [
	'start',
	'end',
	'center',
];
export const BANNER_EDGES: readonly BannerEdge[] = ['top', 'bottom'];
export const DRAWER_SIDES: readonly DrawerSide[] = [
	'top',
	'bottom',
	'start',
	'end',
];
export const EDGE_STYLES: readonly EdgeStyle[] = ['inset', 'flush'];
/** Lowercase `#rrggbb` hex colour pattern for policy appearance tokens. */
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/u;
/** Minimum corner radius in px for policy appearance tokens. */
export const APPEARANCE_RADIUS_MIN = 0;
/** Maximum corner radius in px for policy appearance tokens (`9999` means fully round / pill). */
export const APPEARANCE_RADIUS_MAX = 9999;
export const BUTTON_STYLES: readonly ButtonStyle[] = [
	'filled',
	'outlined',
	'ghost',
];
export const BUTTON_EMPHASES: readonly ButtonEmphasis[] = ['equal', 'accept'];
export const FOOTER_STYLES: readonly FooterStyle[] = ['divided', 'seamless'];

/**
 * The container when no presentation entry matches the place: a Card in the
 * bottom `start` corner, the stock UI's own default.
 */
export const DEFAULT_CONTAINER: Container = Object.freeze({
	position: 'start',
	type: 'card',
});
export const DEFAULT_EDGE_STYLE: EdgeStyle = 'inset';

/** The settings-link notice's id, outside the qualified row id namespace (§10.4). */
export const SETTINGS_LINK_NOTICE = '@settings-link';

/**
 * Semantics flags (D11, §10.12; api.md §3.6). The resolved policy lists,
 * per operation, the flags it requires; a client lacking one keeps that
 * operation off and still shows the rights route.
 */
export const SEMANTICS = [
	'age-range',
	'joint-consent',
	'notice-at-collection',
	'objection-route',
	'per-operation-switches',
	'separate-grants',
	'two-step-opt-back-in',
] as const;
export type SemanticsFlag = (typeof SEMANTICS)[number];

/** The flags each `sem` version supports. */
export const SEMANTICS_BY_VERSION: Readonly<
	Record<string, readonly SemanticsFlag[]>
> = { '2.0': SEMANTICS };

/**
 * D2: `exempt < notice < objectable, opt-out < consent < prohibited`, where
 * `can-object` and `opt-out` are incomparable. True when `a <= b`.
 */
export const requirementAtMost = function requirementAtMost(
	a: Requirement,
	b: Requirement
): boolean {
	if (a === b) {
		return true;
	}
	const rank: Record<Requirement, number> = {
		'can-object': 2,
		consent: 3,
		exempt: 0,
		notice: 1,
		'opt-out': 2,
		prohibited: 4,
	};
	return rank[a] < rank[b];
};

/** §10.1: service, vendor and local operation ids. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u;

export const isLocalId = function isLocalId(value: string): boolean {
	return ID_PATTERN.test(value);
};

export const isPurpose = function isPurpose(value: string): value is Purpose {
	return (PURPOSES as readonly string[]).includes(value);
};

const SYNTHETIC_PREFIX = 'purpose:';

export const baseKey = function baseKey(service: Id): OperationKey {
	return service;
};

export const declaredKey = function declaredKey(
	service: Id,
	operation: Id
): OperationKey {
	return `${service}/${operation}`;
};

export const syntheticKey = function syntheticKey(
	purpose: Purpose
): OperationKey {
	return `${SYNTHETIC_PREFIX}${purpose}`;
};

export type ParsedOperationKey =
	| { kind: 'base'; service: Id }
	| { kind: 'declared'; service: Id; operation: Id }
	| { kind: 'synthetic'; purpose: Purpose };

/** Parses an operation key; returns null for a malformed one. */
export const parseOperationKey = function parseOperationKey(
	key: string
): ParsedOperationKey | null {
	if (key.startsWith(SYNTHETIC_PREFIX)) {
		const purpose = key.slice(SYNTHETIC_PREFIX.length);
		return isPurpose(purpose) ? { kind: 'synthetic', purpose } : null;
	}
	const parts = key.split('/');
	const [service, operation] = parts;
	if (service === undefined || !isLocalId(service)) {
		return null;
	}
	if (parts.length === 1) {
		return { kind: 'base', service };
	}
	if (parts.length === 2 && operation !== undefined && isLocalId(operation)) {
		return { kind: 'declared', operation, service };
	}
	return null;
};

export const isSyntheticKey = function isSyntheticKey(key: string): boolean {
	return key.startsWith(SYNTHETIC_PREFIX);
};

/** `${pack}:${row}`; an id that is already qualified is returned as is. */
export const qualify = function qualify(pack: Id, row: Id): Id {
	return row.includes(':') ? row : `${pack}:${row}`;
};

/** Splits a qualified row id at its first ':'. */
export const splitQualified = function splitQualified(id: Id): {
	pack: Id;
	row: Id;
} {
	const index = id.indexOf(':');
	if (index <= 0) {
		throw new RangeError(`Not a qualified row id: ${id}`);
	}
	return { pack: id.slice(0, index), row: id.slice(index + 1) };
};

/**
 * Widens a known age outward to the release's bounds (§10.2, D24): the
 * smallest aligned range of adjacent cells that contains it. `unknown`
 * stays `unknown`; an open end stays open.
 */
export const ageCell = function ageCell(
	input: AgeInput,
	ageBounds: readonly number[]
): AgeInput {
	if (input === 'unknown') {
		return input;
	}
	const { atLeast, below } = input;
	if (
		(atLeast !== undefined && (!Number.isInteger(atLeast) || atLeast < 0)) ||
		(below !== undefined && (!Number.isInteger(below) || below < 1)) ||
		(atLeast !== undefined && below !== undefined && below <= atLeast)
	) {
		throw new RangeError(`Not an age range: ${JSON.stringify(input)}`);
	}
	const bounds = ageBounds.filter((b) => Number.isInteger(b));
	const lower =
		atLeast === undefined
			? undefined
			: bounds
					.filter((b) => b <= atLeast)
					.reduce<number | undefined>(
						(best, b) => (best === undefined || b > best ? b : best),
						undefined
					);
	const upper =
		below === undefined
			? undefined
			: bounds
					.filter((b) => b >= below)
					.reduce<number | undefined>(
						(best, b) => (best === undefined || b < best ? b : best),
						undefined
					);
	const cell: { atLeast?: number; below?: number } = {};
	if (lower !== undefined) {
		cell.atLeast = lower;
	}
	if (upper !== undefined) {
		cell.below = upper;
	}
	return cell;
};
