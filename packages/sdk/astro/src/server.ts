/**
 * Server helpers for `@inth/astro`.
 *
 * These run inside the Astro middleware and the injected API routes. They
 * resolve first paint for each request through `resolveFirstPaint()` from
 * `@inth/sdk/session` (hosted `/v1/consent/init`, schema-3 `manifest()`, or
 * in-memory `testing()`), and produce the boot payload and first-paint
 * envelope the `.astro` components render from so there is no banner flash
 * and no hydration mismatch.
 */

import type {
	AllConsentNames,
	ExperimentAssignment,
	HasTarget,
	KernelIABState,
	LegacyCondition,
} from '@inth/sdk/engine';
import {
	STORED_NAMES_CHECK,
	storedChoiceNames,
} from '@inth/sdk/modules/persistence';
import { isIABConfigured } from '@inth/sdk/runtime';
import { extractConsentRequestInputs } from '@inth/sdk/schema/types';
import type { GlobalVendorList } from '@inth/sdk/schema/types';
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import {
	DEFAULT_CONSENT_ROUTE_PREFIX,
	DEFAULT_RESOLVE_TIMEOUT_MS,
	fetchServerGvl,
	keepAlive,
	resolveRenderBudgetMs,
	resolveRequestOrigin,
	resolveRequestProjectUrl,
	withResolutionBudget,
} from '@inth/sdk/server';
import type {
	FirstPaintInput,
	FirstPaintResolver,
	ManifestFetch,
} from '@inth/sdk/server';
import {
	createManifestTransport,
	firstPaintPayload,
	RECORD_V4_KEY,
	resolveFirstPaint,
	TEST_RECORD_V4_KEY,
	toPolicyView,
	trimTrailingSlash,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaint,
	FirstPaintOptions,
	VerifiedState,
} from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';
import {
	generatePolicyAppearanceCSS,
	generateThemeCSS,
	mergePolicyAppearanceTheme,
	POLICY_APPEARANCE_STYLE_ID,
} from '@inth/sdk/ui/theme';
import type { PolicyAppearance, Theme } from '@inth/sdk/ui/theme';

import type { AstroFirstPaint } from './banner/first-paint-surface';
import type {
	AstroServerConfig,
	InthLocals,
	InthResolvedOptions,
} from './inth-options.model';
import { assertIABAvailable, isIabPolicy } from './libs/iab-unavailable.model';

/** Input for {@link resolveConsentContext}. */
export interface ResolveConsentContextOptions {
	headers: Headers;
	/**
	 * The absolute request URL. Used to resolve a relative `projectUrl`
	 * against this request's own origin and protocol.
	 */
	url?: string;
	/** The integration options, already normalized. */
	options: InthResolvedOptions;
	/**
	 * This request's experiment arm, resolved by the middleware's
	 * `experimentArm`. Overrides a static `experiment.arm`.
	 */
	experimentArm?: string;
	/** Override fetch, mainly for tests. */
	fetch?: typeof globalThis.fetch;
	/**
	 * Optional custom first-paint resolver (such as `firstPaintForRequest` from
	 * `@inth/sdk/session`). When omitted, `resolveConsentContext` resolves
	 * directly through `resolveFirstPaint()` from `@inth/sdk/session`.
	 */
	firstPaint?: FirstPaintResolver;
	/**
	 * This request's age, registration, and verified state from
	 * `readVerifiedState()` for `resolveFirstPaint()`.
	 */
	firstPaintInput?: FirstPaintInput;
	/**
	 * Render once for every visitor, as a prerendered route does.
	 *
	 * `headers` is ignored so no build-time cookie or privacy signal leaks
	 * into shared HTML. `testing()` still resolves its configured territory;
	 * `hosted()` and `manifest()` stay pending for the browser to resolve.
	 */
	prerendered?: boolean;
	/** Keeps detached work alive past the response on edge runtimes. */
	onBackgroundRevalidate?: (revalidation: Promise<void>) => void;
	/**
	 * Longest to wait for the backend, in milliseconds. Overrides
	 * `middleware.timeoutMs`. `false` waits however long it takes.
	 *
	 * @default 500
	 */
	timeoutMs?: number | false;
}

export { DEFAULT_RESOLVE_TIMEOUT_MS };

/** Process-level caches for schema-3 manifest and wording lookups during SSR. */
const serverManifestCache = new Map<string, V3Manifest>();
const serverWordingCache = new Map<string, V3Wording>();

/** Clear the SSR schema-3 manifest and wording caches (tests). @internal */
export const clearServerManifestCache =
	function clearServerManifestCache(): void {
		serverManifestCache.clear();
		serverWordingCache.clear();
	};

const isPath = (url: string): boolean =>
	url.startsWith('/') && !url.startsWith('//');

const isBelow = function isBelow(pathname: string, prefix: string): boolean {
	const normalized = trimTrailingSlash(prefix);
	return (
		normalized !== '' &&
		(pathname === normalized || pathname.startsWith(`${normalized}/`))
	);
};

const evalFirstPaintHas = function evalFirstPaintHas(
	paint: FirstPaint | null,
	target: HasTarget | LegacyCondition
): boolean {
	if (!paint) {
		return false;
	}
	if (typeof target === 'string') {
		return paint.isOpen(`purpose:${target}`);
	}
	if ('service' in target) {
		if ('operation' in target && target.operation) {
			return paint.isOpen(`${target.service}/${target.operation}`);
		}
		if (paint.isOpen(target.service)) {
			return true;
		}
		const ops = paint.policy.operations.filter(
			(op) => op.service === target.service
		);
		return ops.length > 0 && ops.every((op) => paint.isOpen(op.key));
	}
	if ('and' in target && Array.isArray(target.and)) {
		return target.and.every((child) => evalFirstPaintHas(paint, child));
	}
	if ('or' in target && Array.isArray(target.or)) {
		return target.or.some((child) => evalFirstPaintHas(paint, child));
	}
	if ('not' in target && target.not !== undefined) {
		return !evalFirstPaintHas(paint, target.not);
	}
	return false;
};

const resolveExperiment = function resolveExperiment(
	input: ResolveConsentContextOptions,
	prerendered: boolean
) {
	const { experiment: configured } = input.options;
	if (!configured || prerendered) {
		return undefined;
	}
	const arm = input.experimentArm ?? configured.arm;
	return arm === undefined ? undefined : { ...configured, arm };
};

const buildFirstPaintOptions = function buildFirstPaintOptions(
	input: ResolveConsentContextOptions,
	effectiveHeaders: Headers,
	inputs: InthLocals['inputs'],
	experiment: ReturnType<typeof resolveExperiment>
): Omit<FirstPaintOptions, 'backendURL' | 'transport'> {
	const { options } = input;
	const language =
		options.i18n?.locale ??
		(options.i18n?.detectLanguage === false ? undefined : inputs.language);
	const common: Omit<FirstPaintOptions, 'backendURL' | 'transport'> = {
		headers: effectiveHeaders,
	};
	if (input.firstPaintInput?.age !== undefined) {
		common.age = input.firstPaintInput.age as FirstPaintOptions['age'];
	}
	if (experiment) {
		common.experiment = experiment;
	}
	if (language) {
		common.language = language;
	}
	if (input.firstPaintInput?.registration) {
		common.registration = input.firstPaintInput.registration;
	}
	if (input.firstPaintInput?.state) {
		common.state = input.firstPaintInput.state as VerifiedState;
	}
	return common;
};

const resolveRequestTerritory = function resolveRequestTerritory(
	mode: InthResolvedOptions['mode'],
	inputs: InthLocals['inputs']
): string | null {
	if (mode.type !== 'manifest') {
		return territoryOf(inputs.country, inputs.region);
	}
	if (mode.territory !== undefined) {
		return mode.territory;
	}
	return (
		territoryOf(mode.inputs?.country, mode.inputs?.region) ??
		territoryOf(inputs.country, inputs.region)
	);
};

const settleQuietly = async (task: Promise<unknown>): Promise<void> => {
	try {
		await task;
	} catch {
		// Detached background fill; errors are ignored.
	}
};

const resolveServerIabState = async function resolveServerIabState(input: {
	isIab: boolean;
	paint: FirstPaint | null;
	options: InthResolvedOptions;
	language: string;
	fetch?: typeof globalThis.fetch;
	budgetMs?: number;
	onBackgroundRevalidate?: (revalidation: Promise<void>) => void;
}): Promise<Readonly<KernelIABState> | null> {
	const { iab } = input.options;
	if (!input.isIab || !isIABConfigured(iab) || !iab) {
		return null;
	}
	const tcfAdapter = input.paint?.policy.adapters?.find(
		(adapter) => adapter.kind === 'iab-tcf'
	);
	const rawCmpId = (tcfAdapter?.options as { cmpId?: unknown } | undefined)
		?.cmpId;
	const adapterCmpId = typeof rawCmpId === 'number' ? rawCmpId : null;
	const cmpId = iab.cmpId ?? adapterCmpId;
	let gvl: GlobalVendorList | null = iab.gvl ?? null;
	if (!gvl && iab.gvlUrl) {
		const load = (async (): Promise<GlobalVendorList | null> => {
			try {
				return await fetchServerGvl({
					fetch: input.fetch as ManifestFetch | undefined,
					language: input.language,
					url: iab.gvlUrl as string,
				});
			} catch {
				return null;
			}
		})();
		try {
			gvl = await withResolutionBudget(load, input.budgetMs);
		} catch {
			keepAlive(input.onBackgroundRevalidate, settleQuietly(load));
			gvl = null;
		}
	}
	if (!gvl) {
		return null;
	}
	return {
		authority: null,
		cmpId,
		customVendors: [],
		enabled: true,
		gvl,
		purposeConsents: {},
		purposeLegitimateInterests: {},
		specialFeatureOptIns: {},
		tcString: null,
		vendorConsents: {},
		vendorLegitimateInterests: {},
	};
};

const resolveBackendTarget = function resolveBackendTarget(
	rawUrl: string | undefined,
	input: ResolveConsentContextOptions
): string | null {
	if (!rawUrl) {
		return null;
	}
	const absolute = resolveRequestProjectUrl(rawUrl, {
		headers: input.headers,
		requestUrl: input.url,
	});
	if (!absolute) {
		return null;
	}
	// Never fetch this app's own consent route over the network.
	const ownRoute = input.options.routePrefix ?? DEFAULT_CONSENT_ROUTE_PREFIX;
	const origin = resolveRequestOrigin({
		headers: input.headers,
		requestUrl: input.url,
	});
	try {
		const parsed = new URL(absolute);
		if (
			origin &&
			parsed.origin === origin &&
			isPath(ownRoute) &&
			isBelow(parsed.pathname, ownRoute)
		) {
			return null;
		}
	} catch {
		return null;
	}
	return trimTrailingSlash(absolute);
};

const resolvePaintForMode = async function resolvePaintForMode(
	input: ResolveConsentContextOptions,
	effectiveHeaders: Headers,
	inputs: InthLocals['inputs'],
	experiment: ReturnType<typeof resolveExperiment>,
	budgetMs: number | undefined
): Promise<{ paint: FirstPaint | null; territory: string | null }> {
	const { options } = input;
	const { mode } = options;
	const common = buildFirstPaintOptions(
		input,
		effectiveHeaders,
		inputs,
		experiment
	);

	if (mode.type === 'testing') {
		assertNotProduction('@inth/astro/testing');
		const territory =
			mode.territory !== undefined && mode.territory !== null
				? mode.territory
				: (territoryOf(inputs.country, inputs.region) ??
					territoryOf(mode.country, mode.region) ??
					'DE');
		const iab = mode.iab ?? isIABConfigured(options.iab);
		const transport = createSessionTestingTransport({
			iab,
			presentation: mode.presentation,
			purposes: mode.purposes ?? options.consentCategories,
			territory,
		});
		const paint = await resolveFirstPaint({ ...common, transport });
		return { paint, territory };
	}

	if (input.prerendered === true) {
		return { paint: null, territory: null };
	}

	const configuredBackend =
		mode.type === 'manifest'
			? (mode.projectUrl ?? options.projectUrl)
			: options.projectUrl;
	const backendURL = resolveBackendTarget(configuredBackend, input);
	if (!backendURL) {
		return { paint: null, territory: null };
	}

	const requestTerritory = resolveRequestTerritory(mode, inputs);
	const fetchWithTimeout: FetchLike = (url, init) =>
		(input.fetch ?? globalThis.fetch)(url, {
			...init,
			cache: 'no-store',
			signal:
				budgetMs === undefined ? undefined : AbortSignal.timeout(budgetMs),
		});

	if (mode.type === 'manifest') {
		const cache = mode.snapshot
			? new Map<string, V3Manifest>([[backendURL, mode.snapshot]])
			: serverManifestCache;
		const transportOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL,
			cache,
			fetch: fetchWithTimeout,
			headers: mode.headers,
			wordingCache: serverWordingCache,
		};
		if (requestTerritory !== null) {
			transportOptions.territory = requestTerritory;
		}
		const transport = createManifestTransport(transportOptions);
		const paint = await resolveFirstPaint({ ...common, transport });
		return {
			paint,
			territory: paint.init.resolution.place.territory ?? requestTerritory,
		};
	}

	const paint = await resolveFirstPaint({
		...common,
		backendURL,
		fetch: fetchWithTimeout,
	});
	return {
		paint,
		territory: paint.init.resolution.place.territory ?? requestTerritory,
	};
};

const readInputsForRequest = function readInputsForRequest(
	effectiveHeaders: Headers,
	options: InthResolvedOptions,
	prerendered: boolean
): InthLocals['inputs'] {
	let extracted: InthLocals['inputs'];
	if (prerendered) {
		extracted = options.i18n?.locale ? { language: options.i18n.locale } : {};
	} else {
		extracted = extractConsentRequestInputs(
			effectiveHeaders,
			options.i18n?.locale ? { language: options.i18n.locale } : undefined
		);
	}
	const inputs: InthLocals['inputs'] = {};
	if (extracted.country) {
		inputs.country = extracted.country;
	}
	if (extracted.region) {
		inputs.region = extracted.region;
	}
	if (extracted.language) {
		inputs.language = extracted.language;
	}
	if (extracted.gpc !== undefined) {
		inputs.gpc = extracted.gpc;
	}
	return inputs;
};

const buildServerConfig = function buildServerConfig(params: {
	paint: FirstPaint | null;
	resolvedExperiment: ExperimentAssignment | null;
	inputs: InthLocals['inputs'];
	territory: string | null;
	iabState: Readonly<KernelIABState> | null;
}): AstroServerConfig {
	const { iabState, inputs, paint, resolvedExperiment, territory } = params;
	const config: AstroServerConfig = {};
	if (paint) {
		config.initialFirstPaint = firstPaintPayload(paint);
	}
	if (resolvedExperiment) {
		config.initialExperiment = resolvedExperiment;
	}
	if (inputs.country || inputs.region || inputs.language) {
		const overrides: NonNullable<AstroServerConfig['initialOverrides']> = {};
		if (inputs.country) {
			overrides.country = inputs.country;
		}
		if (inputs.region) {
			overrides.region = inputs.region;
		}
		if (inputs.language) {
			overrides.language = inputs.language;
		}
		config.initialOverrides = overrides;
	}
	if (inputs.gpc !== undefined) {
		config.initialPrivacySignals = { gpc: inputs.gpc };
	}
	if (territory !== null) {
		config.territory = territory;
	}
	if (iabState) {
		config.initialIab = { cmpId: iabState.cmpId, gvl: iabState.gvl };
	}
	return config;
};

const firstPaintOf = (paint: FirstPaint | null): AstroFirstPaint | null => {
	if (!paint) {
		return null;
	}
	const envelope =
		paint.firstLayer === paint.envelope.firstLayer
			? paint.envelope
			: { ...paint.envelope, firstLayer: paint.firstLayer };
	return { envelope, view: toPolicyView(paint.init) };
};

const isTestingProductionError = (
	mode: InthResolvedOptions['mode'],
	error: unknown
): boolean =>
	mode.type === 'testing' &&
	error instanceof Error &&
	error.message.includes('@inth/astro/testing');

/**
 * Resolve first paint for one Astro request through `resolveFirstPaint()`.
 *
 * Reads geo/language/GPC headers and the record v4 cookie, resolves the
 * visitor's policy and first-paint envelope, and leaves the result on
 * `Astro.locals.inth` so the `.astro` components render with no banner flash
 * and no hydration mismatch.
 */
export const resolveConsentContext = async function resolveConsentContext(
	input: ResolveConsentContextOptions
): Promise<InthLocals> {
	const { options } = input;
	const prerendered = input.prerendered === true;
	const startedAt = Date.now();
	const timeoutMs =
		input.timeoutMs ??
		options.middleware?.timeoutMs ??
		DEFAULT_RESOLVE_TIMEOUT_MS;
	const totalMs = resolveRenderBudgetMs(timeoutMs);
	const remainingMs = (): number | undefined =>
		totalMs === undefined
			? undefined
			: Math.max(0, totalMs - (Date.now() - startedAt));

	const effectiveHeaders = prerendered ? new Headers() : input.headers;
	const inputs = readInputsForRequest(effectiveHeaders, options, prerendered);
	const experiment = resolveExperiment(input, prerendered);
	let paint: FirstPaint | null = null;
	let territory: string | null = null;

	const work = resolvePaintForMode(
		input,
		effectiveHeaders,
		inputs,
		experiment,
		remainingMs()
	);
	try {
		({ paint, territory } = await withResolutionBudget(work, remainingMs()));
	} catch (error) {
		if (isTestingProductionError(options.mode, error)) {
			throw error;
		}
		keepAlive(input.onBackgroundRevalidate, settleQuietly(work));
		paint = null;
	}

	const isIab = paint !== null && isIabPolicy(paint.policy);
	assertIABAvailable(isIab, options.iab);

	const language =
		paint?.init.wording.language ??
		options.i18n?.locale ??
		inputs.language ??
		'en';
	const iabState = await resolveServerIabState({
		budgetMs: remainingMs(),
		fetch: input.fetch,
		isIab,
		language: language.split('-')[0] || 'en',
		onBackgroundRevalidate: input.onBackgroundRevalidate,
		options,
		paint,
	});

	const resolvedExperiment: ExperimentAssignment | null =
		paint?.experiment ?? null;
	const config = buildServerConfig({
		iabState,
		inputs,
		paint,
		resolvedExperiment,
		territory,
	});

	const shouldShowBanner = paint !== null && paint.firstLayer !== 'none';
	const hasConsentUi =
		paint !== null &&
		(paint.firstLayer !== 'none' || paint.envelope.controls.length > 0);

	return {
		config,
		experiment: resolvedExperiment,
		firstPaint: firstPaintOf(paint),
		has: (target) => evalFirstPaintHas(paint, target),
		hasConsentUi,
		hasPolicy: paint !== null,
		iabState,
		inputs,
		isIab,
		options,
		prerendered,
		shouldShowBanner,
	};
};

/**
 * Build the boot payload as JSON for a `<script type="application/json" data-inth-config>`
 * data block.
 */
export const buildConfigJSON = function buildConfigJSON(
	config: AstroServerConfig
): string {
	return JSON.stringify(config ?? {}).replace(/</gu, '\\u003c');
};

/**
 * Build the inline `<script>` body that hands the browser its boot payload.
 */
export const buildConfigScript = function buildConfigScript(
	config: AstroServerConfig
): string {
	return `window.__inthAstroConfig=${buildConfigJSON(config)};`;
};

/**
 * Build the theme stylesheet for the configured theme tokens.
 */
export const buildThemeCSS = function buildThemeCSS(
	theme: Theme | undefined
): string {
	return theme ? generateThemeCSS(theme) : '';
};

/**
 * Build the fallback CSS for a policy's appearance tokens.
 */
export const buildPolicyAppearanceCSS = function buildPolicyAppearanceCSS(
	appearance: PolicyAppearance | undefined,
	colorScheme?: InthResolvedOptions['colorScheme']
): string {
	return generatePolicyAppearanceCSS(
		appearance,
		colorScheme === 'none' ? null : colorScheme
	);
};

export { mergePolicyAppearanceTheme, POLICY_APPEARANCE_STYLE_ID };

export { buildColorSchemeScript } from '@inth/sdk/ui/utils/color-scheme';

/**
 * Build the script that shows a prerendered banner at first paint only when
 * the visitor has no stored consent record (v4 session cookie or legacy v3).
 */
export const buildBannerRevealScript = function buildBannerRevealScript(
	storageConfig: InthResolvedOptions['storageConfig'],
	testId: 'consent-banner' | 'iab-consent-banner'
): string {
	const stored = storedChoiceNames(storageConfig);
	const names = [
		RECORD_V4_KEY,
		TEST_RECORD_V4_KEY,
		...stored.choice,
		...stored.notice,
	];
	const json = JSON.stringify(names).replace(/</gu, '\\u003c');
	return `(function(){try{if((${STORED_NAMES_CHECK})(${json}))return;var root=document.querySelector('[data-testid="${testId}-root"][hidden]'),overlay=document.querySelector('[data-testid="${testId}-overlay"][hidden]');if(root){root.hidden=false;root.setAttribute('data-inth-visible','true');if(overlay)overlay.hidden=false}}catch(e){}})();`;
};

export { resolveBrandingModel } from './banner/branding.model';
export type {
	BrandingModel,
	BrandingModelInput,
} from './banner/branding.model';
export {
	iabPromptClassNames,
	joinClasses,
} from './banner/banner-class-names.model';
export type { AstroFirstPaint } from './banner/first-paint-surface';
export type {
	ClassNameMap,
	IABPromptClassNames,
} from './banner/banner-class-names.model';
export { resolveIABPromptModel } from './banner/iab-prompt.model';
export type {
	IABAction,
	IABPromptButton,
	IABPromptModel,
	IABPromptModelInput,
	IABPromptProps,
} from './banner/iab-prompt.model';
export {
	buildConsentBootJSON,
	buildLocalsBootJSON,
	canDeferEngine,
} from './banner/deferred-boot.model';
export { EARLY_CONSENT_TAP_SCRIPT } from '@inth/sdk/surface-actions';
export {
	IAB_PROMPT_SLOT_ATTRIBUTE,
	SESSION_BANNER_ATTRIBUTE,
	SESSION_CSS_ATTRIBUTE,
	SESSION_PROMPT_SLOT_ATTRIBUTE,
} from './banner/prompt-slot.model';
export type { AstroServerConfig } from './inth-options.model';
export {
	firstPaintForRequest,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';

/** Per-request identity the emission guard keys off (`Astro.locals`). */
export interface ConfigEmissionScope {
	inth?: InthLocals;
}

const emitted = new WeakSet<ConfigEmissionScope>();
const stylesEmitted = new WeakSet<ConfigEmissionScope>();

/** @internal */
export const markStylesEmitted = function markStylesEmitted(
	locals: ConfigEmissionScope
): boolean {
	if (stylesEmitted.has(locals)) {
		return false;
	}
	stylesEmitted.add(locals);
	return true;
};

/**
 * Claim the one-per-request emission of the inline config script.
 */
export const markConfigEmitted = function markConfigEmitted(
	locals: ConfigEmissionScope
): boolean {
	if (emitted.has(locals)) {
		return false;
	}
	emitted.add(locals);
	return true;
};

export {
	promptClassNames,
	sessionPromptClassNames,
} from './prompt/prompt-class-names';
export type { PromptClassNames } from './prompt/prompt-class-names';
export type { PromptContainerType } from './prompt/prompt-presentation.model';
export { privacyChoicesLinkIconSvg } from './parts/privacy-choices-link-icon.model';
export type { PromptProps } from './prompt/prompt.model';
export {
	promptFirstPaintSheets,
	renderSessionPromptHTML,
	sessionLinksSheets,
} from './prompt/render-prompt-html';
export {
	resolveSessionPromptModel,
	sessionPresentation,
} from './prompt/session-prompt.model';
export type {
	PromptSession,
	PromptSessionAction,
	PromptSessionClose,
	PromptSessionLink,
	PromptSessionNoticeAction,
	PromptSessionText,
	SessionPromptModel,
	SessionPromptModelInput,
} from './prompt/session-prompt.model';

export {
	INLINE_IAB_STYLES_CSS,
	INLINE_IAB_STYLES_ID,
	INLINE_PARTS_STYLES_CSS,
	INLINE_PARTS_STYLES_ID,
	INLINE_STYLES_CSS,
	INLINE_STYLES_ID,
} from './inline-styles.model';

export {
	clearAstroRouteCaches,
	createConsentRouteHandlers,
	waitUntilFromLocals,
} from './api/create-consent-route-handlers';
export type {
	ConsentRouteHandlerOptions,
	RequestLifetime,
} from './api/create-consent-route-handlers';
export type { AllConsentNames };
