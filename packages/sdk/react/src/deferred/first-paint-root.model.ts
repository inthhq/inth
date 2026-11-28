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
import type { InthProviderMode } from '../provider';

const PURPOSES: readonly AllConsentNames[] = [
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

const TEST_RECORD_V4_KEY = 'inth_test_v4';

const DEFAULT_V3_STORAGE_NAMES = [
	'inth',
	'c15t',
	'privacy-consent-storage',
] as const;

const v3NamesFor = (storageConfig: StorageConfig | undefined): string[] => {
	const custom = storageConfig?.storageKey;
	if (
		!custom ||
		(DEFAULT_V3_STORAGE_NAMES as readonly string[]).includes(custom)
	) {
		return [...DEFAULT_V3_STORAGE_NAMES];
	}
	return [custom, ...DEFAULT_V3_STORAGE_NAMES];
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
		const parts = Array.isArray(condition.and)
			? condition.and
			: [condition.and];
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

type PersistenceOption =
	| boolean
	| { skipHydration?: boolean; storageConfig?: StorageConfig };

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

const cookieField = (
	cookieValue: string,
	field: string
): string | undefined => {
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
	persistence: PersistenceOption | undefined,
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

const isStoredV4NewerThanCookie = (
	raw: string,
	cookieValue: string
): boolean => {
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
	persistence: PersistenceOption | undefined,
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
				raw !== null ||
				hasLegacyBrowserRecord(paint, persistence, storageConfig)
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
	persistence?: PersistenceOption;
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
