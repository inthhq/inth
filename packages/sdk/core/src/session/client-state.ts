/**
 * Shared policies-session projections and option helpers used by the browser
 * client and every framework package:
 * - {@link resolveSessionOptOut} / {@link sameOptOutState}
 * - {@link resolveSessionDeclaredVendors} / {@link resolveSessionVendorChoice} / {@link sameVendorChoice}
 * - {@link resolveSessionLocation}
 * - {@link isSessionIABPolicy}
 * - {@link isRuntimeContract} / {@link assertRemovedOptionsAbsent}
 * - {@link resolveManifestTerritory} / {@link trimTrailingSlash}
 *
 * @packageDocumentation
 */

import type { LocationResponse, OptOutRight } from '@inth/sdk-schema/types';

import type { ConsentSnapshot, ResolvedVendor } from '../consent-kernel.model';
import type { OptionalConsentCategory } from '../consent-record/types';
import {
	allConsentNames,
	consentTypes as defaultConsentTypes,
} from '../consent/consent-types';
import type { AllConsentNames, ConsentType } from '../consent/consent-types';
import type {
	OptOutLock,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutState,
	OptOutVia,
} from '../libs/opt-out-state.model';
import type { RuntimeContract } from '../runtime/consent-runtime.model';
import type { VendorChoice } from './legacy-read/types';
import type { ConsentSession } from './session';

/** Minimum wait before asking a visitor who opted out to opt back in (366 days). */
const OPT_OUT_REPROMPT_WAIT_MS = 366 * 86_400_000;

/** Optional categories in canonical order. */
const OPTIONAL_CATEGORIES: readonly OptionalConsentCategory[] = [
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

/** Canonical opt-out rights order. */
const CANONICAL_OPT_OUT_RIGHTS: readonly OptOutRight[] = [
	'sale',
	'share',
	'targeted_ads',
];

const ACTIVITY_TO_OPT_OUT_RIGHT: Readonly<Record<string, OptOutRight>> = {
	sale: 'sale',
	share: 'share',
	'targeted-ads': 'targeted_ads',
};

/** Default opt-out state when no policy is loaded or an external CMP owns consent. */
export const EMPTY_OPT_OUT_STATE: OptOutState = Object.freeze({
	at: null,
	available: false,
	categories: [],
	decidingCategory: null,
	honored: false,
	lock: null,
	optInPromptAllowedAt: null,
	optedOut: false,
	reference: null,
	rights: [],
	scope: null,
	source: null,
	via: null,
});

const NO_VENDORS: readonly ResolvedVendor[] = Object.freeze([]);

const parseInstantMs = (value: string | undefined): number | null => {
	if (!value) {
		return null;
	}
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Derive {@link OptOutState} from the policies session and current snapshot.
 */
// oxlint-disable-next-line complexity -- Maps policy rights, exercised restrictions, and GPC signals to OptOutState.
export const resolveSessionOptOut = function resolveSessionOptOut(
	session: ConsentSession | null,
	snapshot: ConsentSnapshot
): OptOutState {
	const policy = session?.policy;
	if (!session || !policy || snapshot.externalPermissions !== undefined) {
		return EMPTY_OPT_OUT_STATE;
	}
	const available = policy.rights.length > 0;
	const targetedPurposes = new Set<string>();
	for (const right of policy.rights) {
		for (const target of right.targets) {
			targetedPurposes.add(target.purpose);
		}
	}
	for (const constraint of policy.constraints) {
		if (constraint.requirement === 'opt-out') {
			targetedPurposes.add(constraint.purpose);
		}
	}
	const categories = OPTIONAL_CATEGORIES.filter((category) =>
		targetedPurposes.has(category)
	).reverse();
	const decidingCategory = categories[0] ?? null;

	const activeRights = session.state.rights;
	const activeSignals = session.state.signals.filter(
		(signal) =>
			signal.liftedAt === undefined &&
			policy.signals.some(
				(binding) =>
					binding.activity === signal.activity && binding.right === signal.right
			)
	);
	const optedOut = activeRights.length > 0 || activeSignals.length > 0;
	if (!optedOut) {
		return {
			at: null,
			available,
			categories,
			decidingCategory,
			honored: false,
			lock: null,
			optInPromptAllowedAt: null,
			optedOut: false,
			reference: null,
			rights: [],
			scope: null,
			source: null,
			via: null,
		};
	}

	const gpcLive =
		snapshot.privacySignals.gpc.active && policy.signals.length > 0;
	const hasAccountScope =
		activeRights.some((entry) => entry.scope === 'known-person') ||
		activeSignals.some((entry) => entry.scope === 'known-person');

	let lock: OptOutLock | null = null;
	if (gpcLive) {
		lock = 'gpc-active';
	} else if (hasAccountScope) {
		lock = 'held-by-account';
	}

	const via: OptOutVia =
		activeSignals.length > 0 || lock === 'gpc-active' ? 'signal' : 'request';
	const scope: OptOutReceiptScope = hasAccountScope ? 'account' : 'browser';

	const localRequestIds = new Set(
		session.state.log
			.filter((entry) => entry.effective)
			.map((entry) => entry.requestId)
	);
	let source: OptOutReceiptSource;
	if (activeRights.length === 0 && activeSignals.length > 0) {
		source = 'gpc';
	} else if (
		activeRights.some(
			(entry) =>
				entry.scope === 'device' || localRequestIds.has(entry.requestId)
		)
	) {
		source = 'click';
	} else if (hasAccountScope) {
		source = 'account';
	} else {
		source = 'click';
	}

	let latestAt: number | null = null;
	let latestRef: string | null = null;
	let latestLocalAt: number | null = null;
	let latestLocalRef: string | null = null;
	const recordTime = (
		iso: string,
		requestId: string,
		isLocal: boolean
	): void => {
		const ms = parseInstantMs(iso);
		if (ms !== null && (latestAt === null || ms >= latestAt)) {
			latestAt = ms;
			latestRef = requestId || null;
		} else if (latestRef === null && requestId) {
			latestRef = requestId;
		}
		if (
			isLocal &&
			requestId &&
			(latestLocalRef === null ||
				(ms !== null && (latestLocalAt === null || ms >= latestLocalAt)))
		) {
			latestLocalAt = ms;
			latestLocalRef = requestId;
		}
	};
	for (const entry of activeRights) {
		recordTime(entry.at, entry.requestId, localRequestIds.has(entry.requestId));
	}
	for (const entry of activeSignals) {
		recordTime(
			entry.firstSeenAt,
			entry.requestId,
			localRequestIds.has(entry.requestId)
		);
	}

	const rightById = new Map(policy.rights.map((right) => [right.id, right]));
	const mappedRights = new Set<OptOutRight>();
	const addActivity = (activity: string): void => {
		const mapped = ACTIVITY_TO_OPT_OUT_RIGHT[activity];
		if (mapped) {
			mappedRights.add(mapped);
		}
	};
	for (const entry of activeRights) {
		const def = rightById.get(entry.right);
		for (const activity of def?.activities ?? []) {
			addActivity(activity);
		}
	}
	for (const entry of activeSignals) {
		addActivity(entry.activity);
		const def = rightById.get(entry.right);
		for (const activity of def?.activities ?? []) {
			addActivity(activity);
		}
	}
	const rights = CANONICAL_OPT_OUT_RIGHTS.filter((right) =>
		mappedRights.has(right)
	);

	return {
		at: latestAt,
		available,
		categories,
		decidingCategory,
		honored: true,
		lock,
		optInPromptAllowedAt:
			latestAt === null ? null : latestAt + OPT_OUT_REPROMPT_WAIT_MS,
		optedOut: true,
		reference: latestLocalRef ?? latestRef,
		rights,
		scope,
		source,
		via,
	};
};

const sameStringArray = (
	left: readonly string[],
	right: readonly string[]
): boolean =>
	left.length === right.length &&
	left.every((item, index) => item === right[index]);

/** Value equality for {@link OptOutState} so selectors stay referentially stable. */
export const sameOptOutState = function sameOptOutState(
	left: OptOutState,
	right: OptOutState
): boolean {
	return (
		left === right ||
		(left.at === right.at &&
			left.available === right.available &&
			left.decidingCategory === right.decidingCategory &&
			left.honored === right.honored &&
			left.lock === right.lock &&
			left.optInPromptAllowedAt === right.optInPromptAllowedAt &&
			left.optedOut === right.optedOut &&
			left.reference === right.reference &&
			left.scope === right.scope &&
			left.source === right.source &&
			left.via === right.via &&
			sameStringArray(left.categories, right.categories) &&
			sameStringArray(left.rights, right.rights))
	);
};

/**
 * Derive declared non-IAB vendors from the session's resolved services
 * merged with code-declared vendors from `snapshot.vendors`.
 */
export const resolveSessionDeclaredVendors =
	function resolveSessionDeclaredVendors(
		session: ConsentSession | null,
		snapshot: ConsentSnapshot
	): readonly ResolvedVendor[] {
		const services = session?.view?.services;
		const codeDeclared = snapshot.vendors?.declared ?? NO_VENDORS;
		if (!services || services.length === 0) {
			return codeDeclared;
		}
		const byId = new Map<string, ResolvedVendor>();
		for (const service of services) {
			const resolved: ResolvedVendor = {
				category: service.purpose,
				id: service.id,
				name: service.vendor.name,
				presentable: Boolean(
					service.vendor.name && service.vendor.privacyPolicyUrl
				),
				source: 'manifest',
			};
			if (service.purpose === 'necessary') {
				resolved.disabled = true;
			}
			if (service.vendor.legalName !== undefined) {
				resolved.legalName = service.vendor.legalName;
			}
			if (service.vendor.privacyPolicyUrl !== undefined) {
				resolved.privacyPolicyUrl = service.vendor.privacyPolicyUrl;
			}
			byId.set(service.id, resolved);
		}
		for (const vendor of codeDeclared) {
			if (!byId.has(vendor.id)) {
				byId.set(vendor.id, vendor);
			}
		}
		return [...byId.values()].sort((left, right) =>
			left.id.localeCompare(right.id)
		);
	};

const isOperationKey = (key: string): boolean => !key.startsWith('purpose:');

/**
 * Derive explicit per-service vendor denials from the session state and
 * device-local code-vendor refusals, or `null` when no per-service decision
 * has been recorded.
 */
// oxlint-disable-next-line complexity -- Combines session operation decisions with device-local code-vendor refusals.
export const resolveSessionVendorChoice = function resolveSessionVendorChoice(
	session: ConsentSession | null,
	snapshot: ConsentSnapshot
): Readonly<VendorChoice> | null {
	if (!session?.policy) {
		return snapshot.vendorChoice;
	}
	const { policy, state } = session;
	const opRefusals = state.refusals.filter((entry) =>
		isOperationKey(entry.target)
	);
	const opObjections = state.objections.filter((entry) =>
		isOperationKey(entry.operation)
	);
	const opGrants = state.grants.filter((entry) => isOperationKey(entry.target));
	const opClearedRefusals = state.cleared.refusals.filter((entry) =>
		isOperationKey(entry.target)
	);
	const opClearedObjections = state.cleared.objections.filter((entry) =>
		isOperationKey(entry.operation)
	);
	const isPolicyOwned = (id: string): boolean =>
		session.gates.has(id) ||
		policy.operations.some(
			(op) => op.key === id || op.service === id || op.key.startsWith(`${id}/`)
		);
	const deviceRefused = (snapshot.refusedServices ?? []).filter(
		(id) => !isPolicyOwned(id)
	);
	const hasSessionOps =
		opRefusals.length > 0 ||
		opObjections.length > 0 ||
		opGrants.length > 0 ||
		opClearedRefusals.length > 0 ||
		opClearedObjections.length > 0;
	if (!hasSessionOps) {
		if (deviceRefused.length === 0) {
			return null;
		}
		const sortedDeviceRefused = [...new Set(deviceRefused)].sort();
		if (
			snapshot.vendorChoice &&
			sameStringArray(snapshot.vendorChoice.denied, sortedDeviceRefused)
		) {
			return snapshot.vendorChoice;
		}
		return Object.freeze({
			confirmedAt: snapshot.vendorChoice?.confirmedAt ?? 0,
			denied: Object.freeze(sortedDeviceRefused),
			version: 1,
		});
	}
	const deniedSet = new Set<string>(deviceRefused);
	let confirmedAt =
		deviceRefused.length > 0 ? (snapshot.vendorChoice?.confirmedAt ?? 0) : 0;
	const noteTime = (iso: string): void => {
		const ms = parseInstantMs(iso);
		if (ms !== null && ms > confirmedAt) {
			confirmedAt = ms;
		}
	};
	for (const entry of opRefusals) {
		deniedSet.add(entry.target);
		noteTime(entry.at);
	}
	for (const entry of opObjections) {
		deniedSet.add(entry.operation);
		noteTime(entry.at);
	}
	for (const entry of opGrants) {
		noteTime(entry.at);
	}
	for (const entry of opClearedRefusals) {
		noteTime(entry.at);
	}
	for (const entry of opClearedObjections) {
		noteTime(entry.at);
	}
	return Object.freeze({
		confirmedAt,
		denied: Object.freeze([...deniedSet].sort()),
		version: 1,
	});
};

/** Value equality for {@link VendorChoice}. */
export const sameVendorChoice = function sameVendorChoice(
	left: Readonly<VendorChoice> | null,
	right: Readonly<VendorChoice> | null
): boolean {
	if (left === right) {
		return true;
	}
	if (!left || !right) {
		return false;
	}
	return (
		left.confirmedAt === right.confirmedAt &&
		sameStringArray(left.denied, right.denied)
	);
};

const locationByTerritory = new Map<string, Readonly<LocationResponse>>();

/**
 * Derive a {@link LocationResponse} from a resolved territory code (`'US-CA'`
 * → `{ countryCode: 'US', regionCode: 'CA' }`, `'DE'` → `{ countryCode: 'DE',
 * regionCode: null }`). Wildcard territories (`*`) fall back to `fallback`.
 * Cached per territory so selectors keep reference identity across updates.
 */
export const resolveSessionLocation = function resolveSessionLocation(
	territory: string | null | undefined,
	fallback: Readonly<LocationResponse> | null = null
): Readonly<LocationResponse> | null {
	if (!territory || territory.startsWith('*')) {
		return fallback;
	}
	let cached = locationByTerritory.get(territory);
	if (!cached) {
		const dash = territory.indexOf('-');
		cached =
			dash > 0
				? Object.freeze({
						countryCode: territory.slice(0, dash),
						regionCode: territory.slice(dash + 1) || null,
					})
				: Object.freeze({
						countryCode: territory,
						regionCode: null,
					});
		locationByTerritory.set(territory, cached);
	}
	return cached;
};

/**
 * Whether a snapshot or resolved policy carries the `iab-tcf` adapter.
 */
export const isSessionIABPolicy = function isSessionIABPolicy(
	source:
		| Pick<ConsentSnapshot, 'policy'>
		| { adapters?: readonly { kind: string }[] }
		| null
		| undefined
): boolean {
	if (!source) {
		return false;
	}
	const adapters =
		('adapters' in source && Array.isArray(source.adapters)
			? source.adapters
			: undefined) ??
		('policy' in source ? source.policy?.adapters : undefined);
	return (
		adapters?.some(
			(adapter: { kind: string }) => adapter.kind === 'iab-tcf'
		) === true
	);
};

/** Whether `value` is a valid policies session {@link RuntimeContract}. */
export const isRuntimeContract = (value: unknown): value is RuntimeContract =>
	typeof value === 'object' &&
	value !== null &&
	(value as { contract?: unknown }).contract === 2 &&
	typeof (value as { createKernel?: unknown }).createKernel === 'function';

/**
 * Throws an actionable error if removed options (`userConsent` or `prefetch`)
 * are passed to a provider, client, or server helper.
 */
export const assertRemovedOptionsAbsent = function assertRemovedOptionsAbsent(
	options: unknown,
	pkg: string
): void {
	if (!options || typeof options !== 'object') {
		return;
	}
	const raw = options as Record<string, unknown>;
	if (raw.userConsent !== undefined) {
		throw new Error(
			`${pkg}: \`userConsent\` has been removed. Use \`readVerifiedState()\` + \`resolveFirstPaint()\` (\`firstPaintInput.state\`) from "@inth/sdk/session" on the server, and \`user: { externalId, identityToken }\` on the client.`
		);
	}
	if (raw.prefetch !== undefined) {
		throw new Error(
			`${pkg}: \`prefetch\` has been removed. The policies session reads \`/v1/consent/init\` directly, or use \`resolveFirstPaint()\` / \`firstPaintForRequest()\` from "@inth/sdk/session" for server first paint.`
		);
	}
};

/**
 * Resolve the territory code for a manifest transport from explicit
 * `mode.territory`, `overrides`, or `mode.inputs`.
 */
export const resolveManifestTerritory = function resolveManifestTerritory(
	mode: {
		territory?: string | null;
		inputs?: { country?: string; region?: string };
	},
	overrides?: { country?: string; region?: string }
): string | null | undefined {
	if (mode.territory !== undefined) {
		return mode.territory;
	}
	const country = overrides?.country ?? mode.inputs?.country;
	const region = overrides?.region ?? mode.inputs?.region;
	if (!country) {
		return undefined;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

/**
 * Request headers carrying an explicit manifest territory (`FR`, `US-CA`) to a
 * same-origin `/v1/consent/init` route. Returns `undefined` when absent.
 */
export const territoryRequestHeaders = function territoryRequestHeaders(
	territory: string | null | undefined
): Record<string, string> | undefined {
	if (!territory) {
		return undefined;
	}
	const dash = territory.indexOf('-');
	if (dash > 0) {
		return {
			'x-inth-country': territory.slice(0, dash),
			'x-inth-region': territory.slice(dash + 1),
		};
	}
	return { 'x-inth-country': territory };
};

/** Remove trailing slashes from a URL string. */
export const trimTrailingSlash = (url: string): string =>
	url.replace(/\/+$/u, '');

/** Metadata for displayed consent categories, in the given order (or all categories when empty). */
export const displayedConsentTypes = function displayedConsentTypes(
	categories: readonly AllConsentNames[]
): ConsentType[] {
	const names =
		categories.length > 0
			? categories
			: (allConsentNames as readonly AllConsentNames[]);
	return names.flatMap((name) =>
		defaultConsentTypes
			.filter((type) => type.name === name)
			.map((type) => ({ ...type, display: true }))
	);
};
