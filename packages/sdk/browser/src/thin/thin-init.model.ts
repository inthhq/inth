/**
 * Minimal schema-3 `/v1/consent/init` parsing, storage checks, snapshot
 * construction, and `has()` evaluation for the thin `inth.js` boot shell.
 *
 * Intentionally zero-dependency on `@inth/policies`, `@inth/sdk-schema`, and
 * `core/session` so `inth.js` stays under ~17 KB brotli. Anything outside the
 * standard first-layer choice path wakes `inth.engine.js` with the prefetched
 * init response already stored on `window.__inthInitialDataPromises`.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	AllConsentNames,
	ConsentSnapshot,
	ConsentState,
	HasCondition,
	HasTarget,
	KernelBranding,
} from '@inth/sdk-core';
import {
	PENDING_TAP_KEY,
	PREFETCH_WINDOW_KEY,
} from '@inth/sdk-core/runtime/page-globals';

import type { ScriptTagClientOptions } from '../consent-client.model';

/** Minimal shape of a schema-3 `/v1/consent/init` JSON response. */
export interface ThinInitPayload {
	readonly schema: number;
	readonly serverTime?: string;
	readonly validUntil?: string | null;
	readonly branding?: KernelBranding;
	readonly scriptRegistry?: { readonly load?: readonly unknown[] } | null;
	readonly envelopeInputs?: {
		readonly legalLinks?: {
			readonly privacyPolicy?: string | null;
			readonly cookiePolicy?: string | null;
			readonly termsOfService?: string | null;
		};
		readonly services?: readonly {
			readonly id: string;
			readonly operations?: readonly string[];
			readonly purpose?: string;
		}[];
	};
	readonly policy?: {
		readonly adapters?: readonly { readonly kind?: string }[];
		readonly appearance?: Record<string, unknown> | null;
		readonly constraints?: readonly {
			readonly operation?: string;
			readonly purpose?: string;
			readonly requirement?: string;
			readonly separate?: boolean;
		}[];
		readonly hash?: string;
		readonly operations?: readonly {
			readonly id: string;
			readonly purpose?: string;
			readonly service?: string | null;
		}[];
		readonly presentation?: {
			readonly block?: boolean;
			readonly close?: boolean;
			readonly container?: {
				readonly edge?: string;
				readonly position?: string;
				readonly side?: string;
				readonly type?: 'card' | 'banner' | 'pill' | 'drawer';
			};
			readonly edgeStyle?: string;
			readonly flow?: string;
		};
		readonly rights?: readonly unknown[];
		readonly settings?: {
			readonly firstLayerFloor?: string;
			readonly rejectOnFirstLayer?: boolean;
		};
		readonly signals?: readonly unknown[];
	};
	readonly wording?: {
		readonly default?: string;
		readonly language?: string;
		readonly slots?: readonly (readonly [string, string, boolean?, string?])[];
	};
}

/** Pending accept/reject tap kept across a quick reload before the engine writes record v4. */
export interface ThinPendingTap {
	readonly action: 'accept' | 'reject';
	readonly at: number;
	readonly choicePurposes?: readonly AllConsentNames[];
	readonly policy: string;
}

const OPTIONAL_PURPOSES = [
	'functionality',
	'experience',
	'analytics',
	'marketing',
] as const;

const KNOWN_STORAGE_KEYS = [
	'inth',
	'inth-outbox-v2',
	'c15t',
	'privacy-consent-storage',
] as const;

const DISALLOWED_THIN_OPTION_KEYS = [
	'consentSource',
	'iab',
	'experiment',
	'user',
	'networkBlocker',
	'clearOnRevocation',
	'callbacks',
	'vendors',
	'scriptLoader',
	'storageConfig',
	'persistence',
	'presentation',
	'i18n',
] as const;

const DISALLOWED_THIN_UI_KEYS = [
	'theme',
	'css',
	'stylesheetUrls',
	'mountTarget',
	'container',
	'onOpenSettings',
] as const;

const OPEN_GATE = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([] as readonly string[]),
});

const CLOSED_GATE = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([] as readonly string[]),
});

const MATCHED_RESOLUTION = Object.freeze({
	policy: null,
	status: 'matched',
}) as unknown as ConsentSnapshot['resolution'];

const PENDING_RESOLUTION = Object.freeze({
	policy: null,
	status: 'pending',
}) as unknown as ConsentSnapshot['resolution'];

const OPT_IN_PERMISSIONS: Readonly<ConsentState> = Object.freeze({
	analytics: false,
	experience: false,
	functionality: false,
	marketing: false,
	necessary: true,
});

const hasCookie = function hasCookie(cookies: string, name: string): boolean {
	if (!cookies) {
		return false;
	}
	const prefix = `${name}=`;
	for (const part of cookies.split(';')) {
		if (part.trim().startsWith(prefix)) {
			return true;
		}
	}
	return false;
};

/**
 * Returns `true` when any v4 or legacy consent record exists in `localStorage`
 * or `document.cookie`, or storage cannot be read safely.
 */
export const hasStoredConsentState = function hasStoredConsentState(): boolean {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return false;
	}
	try {
		const cookies = document.cookie;
		for (const key of KNOWN_STORAGE_KEYS) {
			if (
				hasCookie(cookies, key) ||
				window.localStorage.getItem(key) !== null
			) {
				return true;
			}
		}
		return false;
	} catch {
		return true;
	}
};

/** The kernel compares the sorted scope, including necessary. Omit it for inferred categories. */
export const thinChoicePurposes = (
	categories: readonly AllConsentNames[] | undefined
): readonly AllConsentNames[] | undefined =>
	categories &&
	[...new Set<AllConsentNames>(['necessary', ...categories])].sort();

/** Read a pending tap written before reload so fast reloads never lose an optimistic choice. */
export const readThinPendingTap = function readThinPendingTap():
	| ThinPendingTap
	| undefined {
	if (typeof window === 'undefined') {
		return undefined;
	}
	try {
		const raw = window.localStorage.getItem(PENDING_TAP_KEY);
		if (!raw) {
			return undefined;
		}
		const parsed = JSON.parse(raw) as {
			a?: unknown;
			c?: unknown;
			p?: unknown;
			t?: unknown;
		} | null;
		if (
			!parsed ||
			(parsed.a !== 'accept' && parsed.a !== 'reject') ||
			typeof parsed.p !== 'string' ||
			typeof parsed.t !== 'number' ||
			!Number.isSafeInteger(parsed.t)
		) {
			return undefined;
		}
		return {
			action: parsed.a,
			at: parsed.t,
			choicePurposes: Array.isArray(parsed.c)
				? (parsed.c as AllConsentNames[])
				: undefined,
			policy: parsed.p,
		};
	} catch {
		return undefined;
	}
};

/** Persist an optimistic choice synchronously so a quick reload before `inth.engine.js` settles keeps it. */
export const writeThinPendingTap = function writeThinPendingTap(
	tap: ThinPendingTap
): boolean {
	try {
		const payload: Record<string, unknown> = {
			a: tap.action,
			p: tap.policy,
			t: tap.at,
		};
		if (tap.choicePurposes) {
			payload.c = [...tap.choicePurposes];
		}
		window.localStorage.setItem(PENDING_TAP_KEY, JSON.stringify(payload));
		return true;
	} catch {
		return false;
	}
};

/** Validated returning-visitor state read synchronously from record v4 + `keptInit`. */
export interface ThinReturningState {
	readonly hasUnsentOutbox: boolean;
	readonly init: ThinInitPayload;
	readonly needsIdleRefresh: boolean;
	readonly decisionAt: Record<string, number>;
	readonly permissions: Record<string, boolean>;
}

const KEPT_INIT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const KEPT_INIT_REFRESH_MS = 60 * 60 * 1000;
const PURPOSE_DECISION_KEY =
	/^purpose:(?<purpose>analytics|experience|functionality|marketing)\|\1\|\|subject\|device$/u;

const matchesKeptInitKey = (keptKey: unknown, projectUrl: string): boolean => {
	if (typeof keptKey !== 'string') {
		return false;
	}
	const trimmed = projectUrl.replace(/\/+$/u, '');
	const host = typeof window === 'undefined' ? '' : window.location.hostname;
	return keptKey === `${trimmed}|` || keptKey === `${trimmed}|${host}`;
};

const parseReturningDecisions = (
	decisions: Record<string, unknown>,
	requiredPurposes: readonly string[]
): {
	permissions: Record<string, boolean>;
	decisionAt: Record<string, number>;
} | null => {
	const permissions: Record<string, boolean> = {};
	const decisionAt: Record<string, number> = {};
	const entries = Object.entries(decisions);
	if (entries.length === 0) {
		return null;
	}
	for (const [key, raw] of entries) {
		const match = PURPOSE_DECISION_KEY.exec(key);
		const dec = raw as {
			at?: unknown;
			status?: unknown;
			value?: unknown;
		} | null;
		if (
			!match?.groups?.purpose ||
			!dec ||
			typeof dec.value !== 'boolean' ||
			(dec.status !== 'effective' && dec.status !== 'pending')
		) {
			return null;
		}
		const { purpose } = match.groups;
		permissions[purpose] = dec.value;
		const parsedAt =
			typeof dec.at === 'string' ? Date.parse(dec.at) : Number.NaN;
		decisionAt[purpose] = Number.isFinite(parsedAt) ? parsedAt : Date.now();
	}
	for (const purpose of requiredPurposes) {
		if (typeof permissions[purpose] !== 'boolean') {
			return null;
		}
	}
	return { decisionAt, permissions };
};

const readHasUnsentOutbox = (subjectId: unknown): boolean => {
	if (typeof subjectId !== 'string' || !subjectId) {
		return false;
	}
	try {
		const raw = window.localStorage.getItem(`inth-outbox-v2:${subjectId}`);
		if (!raw) {
			return false;
		}
		const parsed = JSON.parse(raw) as unknown;
		if (Array.isArray(parsed)) {
			return parsed.length > 0;
		}
		if (parsed && typeof parsed === 'object' && 'acts' in parsed) {
			const { acts } = parsed as { acts?: unknown };
			return Array.isArray(acts) && acts.length > 0;
		}
		return false;
	} catch {
		return true;
	}
};

const requiredReturningPurposes = (
	init: ThinInitPayload,
	options: ScriptTagClientOptions
): string[] => {
	if (options.consentCategories?.length) {
		return OPTIONAL_PURPOSES.filter((purpose) =>
			options.consentCategories?.includes(purpose)
		);
	}
	const required = new Set<string>();
	for (const constraint of init.policy?.constraints ?? []) {
		if (
			constraint.requirement === 'consent' &&
			typeof constraint.purpose === 'string' &&
			constraint.purpose !== 'necessary'
		) {
			required.add(constraint.purpose);
		}
	}
	return required.size > 0 ? [...required] : [...OPTIONAL_PURPOSES];
};

/** Remove the temporary pending tap once the real engine has committed record v4. */
export const clearThinPendingTap = function clearThinPendingTap(): void {
	try {
		window.localStorage.removeItem(PENDING_TAP_KEY);
	} catch {
		// Storage unavailable.
	}
};

/** Resolve `projectUrl` from client options (trimming trailing slash). */
export const resolveThinProjectUrl = function resolveThinProjectUrl(
	options: ScriptTagClientOptions
): string | undefined {
	const raw =
		options.projectUrl ??
		(typeof options.mode === 'function'
			? (options.mode as { projectUrl?: string }).projectUrl
			: undefined);
	return raw ? raw.replace(/\/+$/u, '') : undefined;
};

const isSupportedHostedMode = (mode: ScriptTagClientOptions['mode']): boolean =>
	mode === undefined ||
	mode === 'hosted' ||
	(typeof mode === 'function' &&
		(mode as { kind?: unknown }).kind === 'hosted') ||
	(typeof mode === 'object' &&
		mode !== null &&
		(mode as { type?: unknown }).type === 'hosted');

const isSupportedThinUI = (ui: ScriptTagClientOptions['ui']): boolean => {
	if (ui === false) {
		return false;
	}
	if (!ui || typeof ui !== 'object') {
		return true;
	}
	if (
		ui.styles === false ||
		ui.noStyle === true ||
		ui.banner === false ||
		ui.dialog === false
	) {
		return false;
	}
	return DISALLOWED_THIN_UI_KEYS.every((key) => ui[key] === undefined);
};

const hasWebViewBridge = (): boolean =>
	typeof window !== 'undefined' &&
	'__inthWebView' in window &&
	(window as unknown as Record<string, unknown>).__inthWebView !== undefined;

/** Whether the configured options can boot on the thin shell before upgrading to `inth.engine.js`. */
export const canUseThinBoot = function canUseThinBoot(
	options: ScriptTagClientOptions
): boolean {
	if (
		options.enabled === false ||
		!resolveThinProjectUrl(options) ||
		!isSupportedHostedMode(options.mode) ||
		(options.contract !== undefined && options.contract !== 'policies') ||
		!isSupportedThinUI(options.ui) ||
		hasWebViewBridge()
	) {
		return false;
	}
	if (DISALLOWED_THIN_OPTION_KEYS.some((key) => options[key] !== undefined)) {
		return false;
	}
	const { overrides } = options;
	return !(
		overrides &&
		(overrides.country !== undefined ||
			overrides.region !== undefined ||
			overrides.gpc !== undefined)
	);
};

const isDesktopSideDrawer = (
	container: NonNullable<
		NonNullable<ThinInitPayload['policy']>['presentation']
	>['container']
): boolean => {
	if (
		container?.type !== 'drawer' ||
		(container.side !== 'start' && container.side !== 'end')
	) {
		return false;
	}
	const isPhone =
		typeof window !== 'undefined' &&
		typeof window.matchMedia === 'function' &&
		window.matchMedia('(max-width: 640px)').matches;
	return !isPhone;
};

const hasUnsupportedPolicyFeature = (
	policy: NonNullable<ThinInitPayload['policy']>
): boolean => {
	if (
		policy.presentation?.flow === 'all-in-one' ||
		isDesktopSideDrawer(policy.presentation?.container)
	) {
		return true;
	}
	if (policy.adapters?.some((adapter) => adapter.kind === 'iab-tcf')) {
		return true;
	}
	if (policy.rights && policy.rights.length > 0) {
		return true;
	}
	if (
		policy.appearance &&
		typeof policy.appearance === 'object' &&
		Object.keys(policy.appearance).length > 0
	) {
		return true;
	}
	return (
		policy.constraints?.some(
			(constraint) =>
				constraint.requirement === 'prohibit' || constraint.separate === true
		) ?? false
	);
};

/** Whether a schema-3 `/v1/consent/init` payload can be served by the thin first-layer banner. */
export const canUseThinInit = function canUseThinInit(
	init: ThinInitPayload,
	options: ScriptTagClientOptions
): boolean {
	if (init.schema !== 3 || !init.policy || !init.wording) {
		return false;
	}
	if (init.branding === 'c15t') {
		return false;
	}
	const { policy } = init;
	const hasConsentChoice =
		policy.settings?.firstLayerFloor === 'choice' ||
		(policy.constraints?.some(
			(constraint) =>
				constraint.requirement === 'consent' &&
				constraint.purpose !== 'necessary'
		) ??
			false);
	if (!hasConsentChoice || hasUnsupportedPolicyFeature(policy)) {
		return false;
	}
	const gpcActive =
		typeof navigator !== 'undefined' &&
		(navigator as Navigator & { globalPrivacyControl?: boolean })
			.globalPrivacyControl === true;
	if (gpcActive && policy.signals && policy.signals.length > 0) {
		return false;
	}
	return !(
		options.remoteScripts !== false &&
		init.scriptRegistry?.load &&
		init.scriptRegistry.load.length > 0
	);
};

interface RawStoredRecordV4 {
	v?: unknown;
	clearGen?: unknown;
	context?: { policy?: unknown } | null;
	decisions?: Record<string, unknown>;
	imported?: unknown[];
	keptInit?: {
		v?: unknown;
		k?: unknown;
		t?: unknown;
		o?: unknown;
		view?: ThinInitPayload;
	};
	subject?: { subjectId?: unknown };
}

const isRecordCleared = (recordClearGen: unknown): boolean => {
	const outboxMeta = window.localStorage.getItem('inth-outbox-v2');
	if (!outboxMeta) {
		return false;
	}
	const parsedOutbox = JSON.parse(outboxMeta) as {
		clearGen?: unknown;
	} | null;
	return Number(parsedOutbox?.clearGen ?? 0) > Number(recordClearGen ?? 0);
};

const isFreshKeptInit = (
	record: RawStoredRecordV4,
	projectUrl: string,
	options: ScriptTagClientOptions
): { ageMs: number; view: ThinInitPayload } | null => {
	const { keptInit } = record;
	if (keptInit?.v !== 1 || !keptInit.view || typeof keptInit.t !== 'number') {
		return null;
	}
	const { view } = keptInit;
	const ageMs = Date.now() - keptInit.t;
	const expired =
		typeof view.validUntil === 'string' &&
		Date.now() + Number(keptInit.o ?? 0) >= Date.parse(view.validUntil);
	if (
		!matchesKeptInitKey(keptInit.k, projectUrl) ||
		ageMs < 0 ||
		ageMs >= KEPT_INIT_MAX_AGE_MS ||
		expired ||
		record.context?.policy !== view.policy?.hash ||
		!canUseThinInit(view, options)
	) {
		return null;
	}
	return { ageMs, view };
};

/**
 * Synchronously read a returning visitor's v4 consent record and inline
 * `keptInit` from `localStorage`. Returns `null` whenever anything needs the
 * full engine (missing/expired `keptInit`, cleared generation, vendor/service
 * overrides, legacy cookies without v4, or missing required purposes).
 */
export const readThinReturningState = function readThinReturningState(
	projectUrl: string,
	options: ScriptTagClientOptions
): ThinReturningState | null {
	if (typeof window === 'undefined') {
		return null;
	}
	try {
		const raw = window.localStorage.getItem('inth');
		if (!raw) {
			return null;
		}
		const record = JSON.parse(raw) as RawStoredRecordV4 | null;
		if (
			!record ||
			record.v !== 4 ||
			!record.decisions ||
			(record.imported && record.imported.length > 0) ||
			isRecordCleared(record.clearGen)
		) {
			return null;
		}
		const kept = isFreshKeptInit(record, projectUrl, options);
		if (!kept) {
			return null;
		}
		const parsed = parseReturningDecisions(
			record.decisions,
			requiredReturningPurposes(kept.view, options)
		);
		if (!parsed) {
			return null;
		}
		return {
			decisionAt: parsed.decisionAt,
			hasUnsentOutbox: readHasUnsentOutbox(record.subject?.subjectId),
			init: kept.view,
			needsIdleRefresh: kept.ageMs >= KEPT_INIT_REFRESH_MS,
			permissions: parsed.permissions,
		};
	} catch {
		return null;
	}
};

const wrapPrefetchPromise = async (
	promise: Promise<ThinInitPayload>
): Promise<{ init: ThinInitPayload } | undefined> => {
	try {
		return { init: await promise };
	} catch {
		return undefined;
	}
};

/**
 * Check whether an inline/edge prelude already placed a matching `/v1/consent/init`
 * promise in `window.__inthInitialDataPromises`. Leaves the entry in place so
 * `inth.engine.js` can still consume it on upgrade.
 */
export const readExistingPrefetchedInit = function readExistingPrefetchedInit(
	projectUrl: string,
	language: string | null
): Promise<ThinInitPayload> | null {
	if (typeof window === 'undefined') {
		return null;
	}
	const entries = (
		window as unknown as Record<
			string,
			| Record<
					string,
					{
						promise?: Promise<{ init?: ThinInitPayload } | undefined>;
						requestContext?: {
							country?: string | null;
							language?: string | null;
							projectUrl?: string;
							region?: string | null;
						};
					}
			  >
			| undefined
		>
	)[PREFETCH_WINDOW_KEY];
	if (!entries) {
		return null;
	}
	let normalizedUrl = projectUrl.replace(/\/+$/u, '');
	try {
		normalizedUrl = new URL(normalizedUrl, window.location.origin)
			.toString()
			.replace(/\/+$/u, '');
	} catch {
		// Keep raw URL if unparseable.
	}
	for (const entry of Object.values(entries)) {
		const ctx = entry?.requestContext;
		if (
			!entry?.promise ||
			!ctx ||
			ctx.projectUrl?.replace(/\/+$/u, '') !== normalizedUrl ||
			(ctx.country ?? null) !== null ||
			(ctx.region ?? null) !== null ||
			(ctx.language ?? null) !== language
		) {
			continue;
		}
		const unwrap = async (): Promise<ThinInitPayload> => {
			const data = await entry.promise;
			if (!data?.init) {
				throw new Error('Empty prefetched init');
			}
			return data.init;
		};
		return unwrap();
	}
	return null;
};

/**
 * Publish the thin shell's `/v1/consent/init` promise onto
 * `window.__inthInitialDataPromises` so `inth.engine.js`'s `withPagePrefetch`
 * reuses the exact same response without sending a second HTTP request.
 */
export const storePrefetchedInit = function storePrefetchedInit(
	projectUrl: string,
	language: string | null,
	promise: Promise<ThinInitPayload>
): void {
	if (typeof window === 'undefined') {
		return;
	}
	let normalizedUrl = projectUrl.replace(/\/+$/u, '');
	try {
		normalizedUrl = new URL(normalizedUrl, window.location.origin)
			.toString()
			.replace(/\/+$/u, '');
	} catch {
		// Keep raw URL if unparseable.
	}
	const gpc =
		typeof navigator !== 'undefined' &&
		(navigator as Navigator & { globalPrivacyControl?: boolean })
			.globalPrivacyControl === true;
	const host = window as unknown as Record<string, Record<string, unknown>>;
	host[PREFETCH_WINDOW_KEY] ??= {};
	const key = `thin:${normalizedUrl}:${language ?? ''}`;
	host[PREFETCH_WINDOW_KEY][key] = {
		promise: wrapPrefetchPromise(promise),
		requestContext: {
			country: null,
			credentials: 'omit',
			gpc,
			language,
			projectUrl: normalizedUrl,
			region: null,
		},
	};
};

/** Extract wording slot map from `/v1/consent/init`. */
export const readWordingSlots = function readWordingSlots(
	init: ThinInitPayload
): Map<string, string> {
	const map = new Map<string, string>();
	for (const entry of init.wording?.slots ?? []) {
		if (typeof entry[0] === 'string' && typeof entry[1] === 'string') {
			map.set(entry[0], entry[1]);
		}
	}
	return map;
};

/** Build the initial pending snapshot before `/v1/consent/init` resolves. */
export const createThinPendingSnapshot = function createThinPendingSnapshot(
	consentCategories?: readonly AllConsentNames[]
): ConsentSnapshot {
	const gates = new Map<
		string,
		{ nextChangeAt: null; open: boolean; reasons: readonly string[] }
	>([
		['purpose:necessary', OPEN_GATE],
		['purpose:functionality', CLOSED_GATE],
		['purpose:experience', CLOSED_GATE],
		['purpose:analytics', CLOSED_GATE],
		['purpose:marketing', CLOSED_GATE],
	]);
	return Object.freeze({
		activeUI: 'none',
		branding: 'inth',
		consentCategories: consentCategories ? [...consentCategories] : null,
		contract: 2,
		effectivePermissions: OPT_IN_PERMISSIONS,
		evaluatedAt: 0,
		explicitChoice: null,
		firstLayer: 'none',
		gates,
		hosting: 'hosted',
		model: 'policies',
		policy: null,
		policyPending: true,
		promptRequirement: Object.freeze({ kind: 'none' }),
		resolution: PENDING_RESOLUTION,
		revision: 0,
		wording: null,
	}) as unknown as ConsentSnapshot;
};

type GateMap = Map<
	string,
	{ nextChangeAt: null; open: boolean; reasons: readonly string[] }
>;

const populateServiceGates = (
	init: ThinInitPayload,
	permissions: Record<string, boolean>,
	gates: GateMap
): void => {
	const purposeOpen = (purpose: string | undefined): boolean =>
		!purpose || purpose === 'necessary' || Boolean(permissions[purpose]);
	for (const service of init.envelopeInputs?.services ?? []) {
		const open = purposeOpen(service.purpose);
		gates.set(service.id, open ? OPEN_GATE : CLOSED_GATE);
		for (const operation of service.operations ?? []) {
			gates.set(`${service.id}/${operation}`, open ? OPEN_GATE : CLOSED_GATE);
		}
	}
	for (const operation of init.policy?.operations ?? []) {
		if (!operation.service) {
			continue;
		}
		const open = purposeOpen(operation.purpose);
		gates.set(
			`${operation.service}/${operation.id}`,
			open ? OPEN_GATE : CLOSED_GATE
		);
		if (!gates.has(operation.service)) {
			gates.set(operation.service, open ? OPEN_GATE : CLOSED_GATE);
		}
	}
};

const buildThinChoiceCategories = (
	permissions: Record<string, boolean>,
	decisionAt: Record<string, number>,
	scope: readonly (typeof OPTIONAL_PURPOSES)[number][],
	fingerprint: string
) => {
	const basis = Object.freeze({ fingerprint, kind: 'choice-v1' as const });
	const categories: Record<
		string,
		{
			basis: { fingerprint: string; kind: 'choice-v1' };
			confirmedAt: number;
			value: boolean;
		}
	> = {};
	for (const purpose of scope) {
		if (typeof permissions[purpose] !== 'boolean') {
			continue;
		}
		categories[purpose] = Object.freeze({
			basis,
			confirmedAt: decisionAt[purpose] ?? Date.now(),
			value: permissions[purpose],
		});
	}
	return Object.freeze({
		categories: Object.freeze(categories),
		version: 3,
	});
};

const computeThinPurposePermissions = (params: {
	readonly choice?: {
		readonly action: 'accept' | 'reject';
		readonly at: number;
	};
	readonly decisions?: {
		readonly permissions: Record<string, boolean>;
		readonly at: Record<string, number>;
	};
	readonly scopeSet: ReadonlySet<string>;
}): {
	decisionAt: Record<string, number>;
	gates: GateMap;
	permissions: Record<string, boolean>;
} => {
	const permissions: Record<string, boolean> = { necessary: true };
	const decisionAt: Record<string, number> = {};
	const gates: GateMap = new Map([['purpose:necessary', OPEN_GATE]]);
	for (const purpose of OPTIONAL_PURPOSES) {
		let allowed = false;
		if (params.decisions) {
			allowed = Boolean(params.decisions.permissions[purpose]);
			decisionAt[purpose] = params.decisions.at[purpose] ?? Date.now();
		} else if (params.choice) {
			allowed =
				params.choice.action === 'accept' && params.scopeSet.has(purpose);
			decisionAt[purpose] = params.choice.at;
		}
		permissions[purpose] = allowed;
		gates.set(`purpose:${purpose}`, allowed ? OPEN_GATE : CLOSED_GATE);
	}
	return { decisionAt, gates, permissions };
};

/** Build a matched snapshot from `/v1/consent/init`, optionally with an optimistic or restored choice. */
export const buildThinSnapshot = function buildThinSnapshot(input: {
	readonly init: ThinInitPayload;
	readonly consentCategories?: readonly AllConsentNames[];
	readonly choice?: {
		readonly action: 'accept' | 'reject';
		readonly at: number;
	};
	readonly decisions?: {
		readonly permissions: Record<string, boolean>;
		readonly at: Record<string, number>;
	};
	readonly revision: number;
}): ConsentSnapshot {
	const { choice, consentCategories, decisions, init, revision } = input;
	const hasChoice = Boolean(choice || decisions);
	const scope = consentCategories?.length
		? OPTIONAL_PURPOSES.filter((purpose) => consentCategories.includes(purpose))
		: [...OPTIONAL_PURPOSES];
	const { decisionAt, gates, permissions } = computeThinPurposePermissions({
		choice,
		decisions,
		scopeSet: new Set<string>(scope),
	});
	populateServiceGates(init, permissions, gates);

	const explicitChoice = hasChoice
		? buildThinChoiceCategories(
				permissions,
				decisionAt,
				scope,
				init.policy?.hash ?? 'thin-policy'
			)
		: null;

	return Object.freeze({
		activeUI: hasChoice ? 'none' : 'banner',
		branding: init.branding ?? 'inth',
		consentCategories: consentCategories ? [...consentCategories] : null,
		contract: 2,
		effectivePermissions: Object.freeze(permissions) as unknown as ConsentState,
		evaluatedAt: choice?.at ?? Date.now(),
		explicitChoice,
		firstLayer: hasChoice ? 'none' : 'choice',
		gates,
		hosting: 'hosted',
		model: 'policies',
		policy: init.policy ?? null,
		policyPending: false,
		promptRequirement: Object.freeze({
			kind: hasChoice ? 'none' : 'choice',
		}),
		resolution: MATCHED_RESOLUTION,
		revision,
		wording: init.wording ?? null,
	}) as unknown as ConsentSnapshot;
};

/** Evaluate `inth.has(target)` against the thin snapshot's gates and permissions. */
export const thinHas = function thinHas(
	snapshot: ConsentSnapshot,
	target: HasTarget | HasCondition<AllConsentNames>
): boolean {
	const evalOne = (value: unknown): boolean => {
		if (typeof value === 'string') {
			const purpose = value === 'measurement' ? 'analytics' : value;
			const gate = snapshot.gates?.get(`purpose:${purpose}`);
			if (gate) {
				return gate.open;
			}
			return Boolean(
				(snapshot.effectivePermissions as Record<string, boolean>)[purpose]
			);
		}
		if (typeof value === 'object' && value !== null) {
			const cond = value as {
				and?: unknown;
				not?: unknown;
				operation?: unknown;
				or?: unknown;
				service?: unknown;
			};
			if (cond.and !== undefined) {
				const list = Array.isArray(cond.and) ? cond.and : [cond.and];
				return list.every(evalOne);
			}
			if (cond.or !== undefined) {
				const list = Array.isArray(cond.or) ? cond.or : [cond.or];
				return list.some(evalOne);
			}
			if (cond.not !== undefined) {
				return !evalOne(cond.not);
			}
			if (typeof cond.service === 'string') {
				const key =
					typeof cond.operation === 'string'
						? `${cond.service}/${cond.operation}`
						: cond.service;
				return snapshot.gates?.get(key)?.open === true;
			}
		}
		return false;
	};
	return evalOne(target);
};
