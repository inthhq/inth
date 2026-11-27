/**
 * Policies-session helpers shared by `root-engine.tsx` on the server and in
 * the browser:
 * - contract-2 stored-choice check for returning visitors whose engine can
 *   wait for the page's priority images;
 * - read-only render-time decision for preloading `@inth/sdk/modules/script-loader`;
 * - streamed-state transport that holds `/init` until a streamed `state`
 *   promise settles without suspending page children.
 *
 * @internal
 */
import type { InthProviderMode } from '@inth/react/provider';
import type {
	AllConsentNames,
	HasCondition,
	KernelOverrides,
	StorageConfig,
} from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { RuntimeContract } from '@inth/sdk/runtime';
import {
	createManifestTransport,
	createV2Transport,
	policyPacks,
} from '@inth/sdk/session';
import type {
	FetchLike,
	FirstPaintPayload,
	PolicyPacksOptions,
	V2Transport,
} from '@inth/sdk/session';
import { createSessionTestingTransport } from '@inth/sdk/testing';

const inlineJSON = (value: unknown): string =>
	JSON.stringify(value)
		.replace(/</gu, '\\u003c')
		.replace(/\u2028/gu, '\\u2028')
		.replace(/\u2029/gu, '\\u2029');

const PURPOSES: readonly AllConsentNames[] = [
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

const TEST_RECORD_V4_KEY = 'inth_test_v4';
const PAGE_RENDER_KEY = '__inthRender';
const ENDED_RENDERS_KEY = '__inthEndedRenders';

const DEFAULT_V3_STORAGE_NAMES = [
	'inth',
	'c15t',
	'privacy-consent-storage',
] as const;

const LOADER_FIELDS: readonly (keyof Script)[] = [
	'alwaysLoad',
	'anonymizeId',
	'callbackOnly',
	'iabLegIntPurposes',
	'iabPurposes',
	'iabSpecialFeatures',
	'integration',
	'observeConsentBeforeLoad',
	'onBeforeLoad',
	'onConsentChange',
	'onDispose',
	'onError',
	'onLoad',
	'persistAfterConsentRevoked',
	'persistAfterDispose',
	'serverStart',
	'textContent',
	'validate',
	'vendor',
	'vendorDetails',
	'vendorId',
	'operation',
	'purpose',
	'service',
];

const SERVER_STARTED_ENGINE_FIELDS: readonly (keyof Script)[] = [
	'onDispose',
	'onError',
	'onLoad',
	'persistAfterDispose',
];

const isPlainScript = (script: Script): boolean =>
	typeof script.src === 'string' &&
	script.src !== '' &&
	LOADER_FIELDS.every((field) => script[field] === undefined);

const observesConsent = (script: Script): boolean =>
	script.observeConsentBeforeLoad === true &&
	typeof script.onConsentChange === 'function';

const v3NamesFor = (storageConfig: StorageConfig | undefined): string[] => {
	const custom = storageConfig?.storageKey;
	if (!custom || (DEFAULT_V3_STORAGE_NAMES as readonly string[]).includes(custom)) {
		return [...DEFAULT_V3_STORAGE_NAMES];
	}
	return [custom, ...DEFAULT_V3_STORAGE_NAMES];
};

const STORED_NAMES_CHECK =
	'function(k){var a=[];try{a=document.cookie.split(/;\\s*/)}catch(x){}for(var j=0;j<k.length;j++){var p=k[j]+"=";for(var u=0;u<a.length;u++)if(!a[u].indexOf(p)&&a[u].length>p.length)return true;try{var v=localStorage.getItem(k[j]);if(v!==null&&v!=="")return true}catch(x){}}return false}';

const pageRenderFor = (renderId: string): string => {
	const id = inlineJSON(renderId);
	return `var g=window.${PAGE_RENDER_KEY},e=window.${ENDED_RENDERS_KEY};if(e&&e.indexOf&&e.indexOf(${id})>=0)g={id:${inlineJSON(`${renderId}:ended`)},starts:{}};else if(!g||g.id!==${id})g=window.${PAGE_RENDER_KEY}={id:${id},starts:{}};`;
};

const isGateKeyOpen = (
	open: ReadonlySet<string>,
	operations: ReadonlySet<string>,
	purpose: string
): boolean => {
	if (!(PURPOSES as readonly string[]).includes(purpose)) {
		return false;
	}
	const siteKey = `site-${purpose}`;
	const key = operations.has(siteKey)
		? siteKey
		: `purpose:${purpose === 'necessary' ? 'functionality' : purpose}`;
	return open.has(key);
};

const isConditionOpen = (
	condition: HasCondition<AllConsentNames>,
	open: ReadonlySet<string>,
	operations: ReadonlySet<string>
): boolean => {
	if (typeof condition === 'string') {
		return isGateKeyOpen(open, operations, condition);
	}
	if (typeof condition !== 'object' || condition === null) {
		return false;
	}
	if ('and' in condition) {
		const parts = Array.isArray(condition.and) ? condition.and : [condition.and];
		return (
			parts.length > 0 &&
			parts.every((part) => isConditionOpen(part, open, operations))
		);
	}
	if ('or' in condition) {
		const parts = Array.isArray(condition.or) ? condition.or : [condition.or];
		return (
			parts.length > 0 &&
			parts.some((part) => isConditionOpen(part, open, operations))
		);
	}
	if ('not' in condition) {
		return !isConditionOpen(condition.not, open, operations);
	}
	return false;
};

/** Whether `script`'s contract-2 gate is open in `paint` (no global registration needed). */
const isScriptOpenAtFirstPaint = (
	script: Script,
	paint: FirstPaintPayload
): boolean => {
	const open = new Set(paint.open);
	const operations = new Set(paint.operations);
	const service = script.service ?? script.vendor;
	if (service !== undefined) {
		const key =
			script.operation === undefined
				? service
				: `${service}/${script.operation}`;
		return open.has(key);
	}
	const purpose =
		script.purpose ??
		(typeof script.category === 'string' ? script.category : undefined) ??
		(script.alwaysLoad && script.category === undefined
			? 'necessary'
			: undefined);
	if (purpose !== undefined) {
		return isGateKeyOpen(open, operations, purpose);
	}
	if (script.category && typeof script.category === 'object') {
		return isConditionOpen(script.category, open, operations);
	}
	return false;
};

const firstPaintScriptsNeedEngine = (
	scripts: readonly Script[] | undefined,
	paint: FirstPaintPayload,
	serverStart: boolean,
	plainStart: boolean,
	started: (script: Script) => boolean
): boolean =>
	Boolean(
		scripts?.some((script) =>
			isScriptOpenAtFirstPaint(script, paint)
				? SERVER_STARTED_ENGINE_FIELDS.some(
						(field) => script[field] !== undefined && script[field] !== false
					) ||
					(!(
						serverStart &&
						script.serverStart &&
						script.src &&
						started(script)
					) &&
						!(plainStart && isPlainScript(script)))
				: observesConsent(script)
		)
	);

export interface FirstPaintStoredChoiceCheckOptions {
	clearOnRevocation?: unknown;
	consentSource?: unknown;
	enabled?: boolean;
	experiment?: unknown;
	firstPaint?: FirstPaintPayload;
	networkBlocker?: { enabled?: boolean } | false;
	now?: number;
	persistence?:
		| boolean
		| { skipHydration?: boolean; storageConfig?: StorageConfig };
	renderId: string;
	scriptLoader?: { serverStart?: boolean };
	scripts?: readonly Script[];
	startedKeys?: ReadonlySet<string>;
	storageConfig?: StorageConfig;
}

const canDeferFirstPaintRoot = (
	options: FirstPaintStoredChoiceCheckOptions
): boolean => {
	const { firstPaint, now } = options;
	if (
		!firstPaint ||
		now === undefined ||
		firstPaint.firstLayer !== 'none' ||
		options.consentSource ||
		(typeof options.persistence === 'object' &&
			options.persistence.skipHydration === false)
	) {
		return false;
	}
	return !(
		options.clearOnRevocation ||
		options.experiment ||
		options.enabled === false ||
		(options.networkBlocker && options.networkBlocker.enabled !== false)
	);
};

/**
 * Contract-2 stored-choice check inline script for a returning visitor whose
 * engine can wait for the page's priority images. Returns `undefined` when
 * the browser must load the engine at once.
 */
export const firstPaintStoredChoiceCheck = function firstPaintStoredChoiceCheck(
	options: FirstPaintStoredChoiceCheckOptions
): string | undefined {
	if (!canDeferFirstPaintRoot(options)) {
		return undefined;
	}
	const { firstPaint, startedKeys } = options;
	if (!firstPaint) {
		return undefined;
	}
	const serverStart = Boolean(
		options.scripts?.length && options.scriptLoader?.serverStart !== false
	);
	if (
		firstPaintScriptsNeedEngine(
			options.scripts,
			firstPaint,
			serverStart,
			options.persistence !== false && !options.consentSource,
			(script) => startedKeys?.has(script.resourceKey ?? script.id) === true
		)
	) {
		return undefined;
	}
	const storageConfig =
		(typeof options.persistence === 'object'
			? options.persistence.storageConfig
			: undefined) ?? options.storageConfig;
	const deadline =
		firstPaint.nextChangeAt === null
			? null
			: Date.parse(firstPaint.nextChangeAt);
	const gpc = firstPaint.gpc
		? ''
		: 'try{if(navigator.globalPrivacyControl===true)return true}catch(x){}';
	const v3 =
		firstPaint.cookie.name === TEST_RECORD_V4_KEY
			? []
			: v3NamesFor(storageConfig);
	const check = `var K=${inlineJSON(firstPaint.cookie.name)},P=${inlineJSON(firstPaint.cookie.value)},D=${inlineJSON(deadline)},Q=${inlineJSON(v3)},H=${STORED_NAMES_CHECK},z=function(){${gpc}if(D!==null&&!(Date.now()<D))return true;try{for(var a=document.cookie.split(/;\\s*/),j=0,v=null;j<a.length;j++){var m=a[j].indexOf('=');if(a[j].slice(0,m)===K)v=a[j].slice(m+1)}if(v!==P)return true}catch(x){return true}if(P===null){try{if(localStorage.getItem(K)!==null)return true}catch(x){}return H(Q)}try{var ls=localStorage.getItem(K);if(ls){var rec=JSON.parse(ls),rm=('&'+P+'&').match(/&r=([^&]*)/),tm=('&'+P+'&').match(/&t=([^&]*)/);if(rm&&rec&&typeof rec.revision==='string'&&encodeURIComponent(rec.revision)!==rm[1])return true;if(tm&&tm[1]&&rec&&rec.decisions){var ct=parseInt(tm[1],36);for(var dk in rec.decisions){var at=Date.parse(rec.decisions[dk]&&rec.decisions[dk].at);if(at>ct)return true}}}}catch(x){return true}return false};`;
	return `(function(){${pageRenderFor(options.renderId)}${check}g.current=function(){try{return!z()}catch(x){return false}}})()`;
};

const readBrowserCookie = (name: string): string | null => {
	try {
		for (const part of document.cookie.split(/;\s*/u)) {
			const index = part.indexOf('=');
			if (index > 0 && part.slice(0, index) === name) {
				return part.slice(index + 1);
			}
		}
	} catch {
		return null;
	}
	return null;
};

const cookieField = (cookieValue: string, field: string): string | undefined => {
	const prefix = `${field}=`;
	for (const part of cookieValue.split('&')) {
		if (part.startsWith(prefix)) {
			return part.slice(prefix.length);
		}
	}
	return undefined;
};

const hasLegacyBrowserRecord = (
	paint: FirstPaintPayload,
	persistence: FirstPaintStoredChoiceCheckOptions['persistence'],
	storageConfig: StorageConfig | undefined
): boolean => {
	const names =
		paint.cookie.name === TEST_RECORD_V4_KEY
			? []
			: v3NamesFor(
					(typeof persistence === 'object'
						? persistence.storageConfig
						: undefined) ?? storageConfig
				);
	for (const name of names) {
		const v = localStorage.getItem(name);
		if (v !== null && v !== '') {
			return true;
		}
		if (readBrowserCookie(name)) {
			return true;
		}
	}
	return false;
};

const isStoredV4NewerThanCookie = (raw: string, cookieValue: string): boolean => {
	const rec = JSON.parse(raw) as {
		revision?: string;
		decisions?: Record<string, { at?: string }>;
	};
	const cookieRev = cookieField(cookieValue, 'r');
	if (
		cookieRev !== undefined &&
		typeof rec.revision === 'string' &&
		encodeURIComponent(rec.revision) !== cookieRev
	) {
		return true;
	}
	const cookieTimeField = cookieField(cookieValue, 't');
	if (cookieTimeField && rec.decisions) {
		const cookieTime = Number.parseInt(cookieTimeField, 36);
		for (const decision of Object.values(rec.decisions)) {
			if (decision?.at && Date.parse(decision.at) > cookieTime) {
				return true;
			}
		}
	}
	return false;
};

const isBrowserStateStale = (
	paint: FirstPaintPayload,
	persistence: FirstPaintStoredChoiceCheckOptions['persistence'],
	storageConfig: StorageConfig | undefined
): boolean => {
	try {
		if (
			!paint.gpc &&
			(navigator as { globalPrivacyControl?: unknown }).globalPrivacyControl ===
				true
		) {
			return true;
		}
	} catch {
		// Ignore restricted navigator access.
	}
	if (
		paint.nextChangeAt !== null &&
		!(Date.now() < Date.parse(paint.nextChangeAt))
	) {
		return true;
	}
	if (persistence === false) {
		return false;
	}
	if (readBrowserCookie(paint.cookie.name) !== paint.cookie.value) {
		return true;
	}
	try {
		const raw = localStorage.getItem(paint.cookie.name);
		if (paint.cookie.value === null) {
			return (
				raw !== null || hasLegacyBrowserRecord(paint, persistence, storageConfig)
			);
		}
		return raw !== null && isStoredV4NewerThanCookie(raw, paint.cookie.value);
	} catch {
		return true;
	}
};

export interface PreloadScriptLoaderCheckOptions {
	consentSource?: unknown;
	enabled?: boolean;
	firstPaint?: FirstPaintPayload;
	persistence?: FirstPaintStoredChoiceCheckOptions['persistence'];
	scripts?: readonly Script[];
	storageConfig?: StorageConfig;
}

/**
 * Pure read-only check during browser render: should the root preload
 * `@inth/sdk/modules/script-loader` before hydration? Writes nothing.
 */
export const shouldPreloadScriptLoader = function shouldPreloadScriptLoader(
	options: PreloadScriptLoaderCheckOptions
): boolean {
	if (typeof document === 'undefined' || !options.scripts?.length) {
		return false;
	}
	if (options.enabled === false) {
		return true;
	}
	if (options.consentSource || !options.firstPaint) {
		return false;
	}
	if (
		isBrowserStateStale(
			options.firstPaint,
			options.persistence,
			options.storageConfig
		)
	) {
		return false;
	}
	return options.scripts.some((script) =>
		isScriptOpenAtFirstPaint(script, options.firstPaint as FirstPaintPayload)
	);
};

export interface StreamedStateResolution {
	mode?: InthProviderMode;
	overrides?: KernelOverrides;
	projectUrl?: string;
}

const territoryFromOverrides = (
	overrides: KernelOverrides | undefined
): string | undefined => {
	const country = overrides?.country?.trim().toUpperCase();
	if (!country) {
		return undefined;
	}
	const region = overrides?.region?.trim().toUpperCase();
	if (!region) {
		return country;
	}
	return region.includes('-') ? region : `${country}-${region}`;
};

const buildTransportFor = (
	resolved: StreamedStateResolution,
	pkg: string
): V2Transport => {
	const { mode, overrides, projectUrl } = resolved;
	if (mode && typeof mode === 'object') {
		if (mode.type === 'testing') {
			const territory =
				'territory' in mode && mode.territory !== undefined
					? mode.territory
					: territoryFromOverrides(overrides);
			return createSessionTestingTransport({
				territory: territory ?? 'DE',
			});
		}
		if (mode.type === 'manifest' && projectUrl) {
			const territory =
				'territory' in mode && mode.territory !== undefined
					? mode.territory
					: territoryFromOverrides(overrides);
			const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
				backendURL: projectUrl,
				fetch:
					'fetch' in mode ? (mode.fetch as FetchLike | undefined) : undefined,
				headers: 'headers' in mode ? mode.headers : undefined,
			};
			if (territory !== undefined) {
				manifestOptions.territory = territory;
			}
			return createManifestTransport(manifestOptions);
		}
	}
	if (!projectUrl) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use testing() in tests.`
		);
	}
	return createV2Transport({ backendURL: projectUrl });
};

/**
 * A policies session contract whose transport waits for a streamed `state`
 * promise before calling `/init`, without suspending the page tree.
 */
export const createStreamedStateContract = function createStreamedStateContract<
	State,
>(
	settled: Promise<State | undefined>,
	resolveTarget: (state: State | undefined) => StreamedStateResolution,
	options: {
		onIdentityTokenExpired?: PolicyPacksOptions['onIdentityTokenExpired'];
		pkg: string;
	}
): RuntimeContract {
	let delegatePromise: Promise<V2Transport> | undefined;
	const loadDelegate = (): Promise<V2Transport> => {
		delegatePromise ??= (async () =>
			buildTransportFor(resolveTarget(await settled), options.pkg))();
		return delegatePromise;
	};
	const transport: V2Transport = {
		async commands(body) {
			return await (await loadDelegate()).commands(body);
		},
		async impressions(body) {
			const delegate = await loadDelegate();
			if (delegate.impressions) {
				await delegate.impressions(body);
			}
		},
		async init(query) {
			return await (await loadDelegate()).init(query);
		},
		async state(body) {
			return await (await loadDelegate()).state(body);
		},
	};
	return policyPacks(
		options.onIdentityTokenExpired
			? { onIdentityTokenExpired: options.onIdentityTokenExpired, transport }
			: { transport }
	);
};
