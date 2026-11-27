import type { Script, ScriptCallbackInfo } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	SetGlobalPathStep,
	VendorManifest,
} from '../../vendor-manifest.model';
import { createScriptReuse } from '../_shared/create-script-reuse';
import { booleanDataAttribute } from '../_shared/data-attribute.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		databuddy?: {
			track: (eventName: string, properties?: Record<string, unknown>) => void;
			screenView: (
				screenName?: string,
				properties?: Record<string, unknown>
			) => void;
			clear: () => void;
			flush: () => void;
			setGlobalProperties: (properties: Record<string, unknown>) => void;
			trackCustomEvent: (
				eventName: string,
				properties?: Record<string, unknown>
			) => void;
			options: {
				disabled: boolean;
				[key: string]: unknown;
			};
		};
		databuddyConfig?: {
			clientId?: string;
			apiUrl?: string;
			[key: string]: unknown;
		};
		databuddyReplay?: {
			stop: () => void;
		};
	}
}

const cdnBaseUrl = 'https://cdn.databuddy.cc';
const defaultApiUrl = 'https://basket.databuddy.cc';

type DatabuddyFile = 'databuddy' | 'replay';

// Databuddy publishes no hashes, so known pinned releases carry SRI here.
const releaseIntegrity: Readonly<
	Record<string, Readonly<Record<DatabuddyFile, string>>>
> = {
	'2026-10-30.1': {
		databuddy:
			'sha384-xXKfqQUu53gQi7i1OUzZ1t/rlpkyILPqMsDxO4MQH70gAX/yiDVUj1JogQaW0M2s',
		replay:
			'sha384-naub2msIlvDqEZRXGKjjR1CEOa9ZNszRcSgfitF8vO2qgKGlygxmOkxzH/puniCl',
	},
};

const resolveCdnFile = function resolveCdnFile(
	file: DatabuddyFile,
	version: string | undefined
): { integrity: string | undefined; name: string; src: string } {
	const name = version === undefined ? `${file}.js` : `${file}.${version}.js`;
	return {
		integrity:
			version !== undefined && Object.hasOwn(releaseIntegrity, version)
				? releaseIntegrity[version]?.[file]
				: undefined,
		name,
		src: `${cdnBaseUrl}/${name}`,
	};
};

const disableTracker = {
	path: ['databuddy', 'options', 'disabled'],
	type: 'setGlobalPath',
	value: true,
} satisfies SetGlobalPathStep;

const enableTracker = {
	...disableTracker,
	value: false,
} satisfies SetGlobalPathStep;

// Removing `<script>` does not cancel an in-flight download, and databuddy.js
// reads window.databuddyConfig on execution.
const disableConfig = {
	path: ['databuddyConfig', 'disabled'],
	type: 'setGlobalPath',
	value: true,
} satisfies SetGlobalPathStep;

const enableConfig = {
	...disableConfig,
	value: false,
} satisfies SetGlobalPathStep;

export const databuddyManifest = {
	...vendorManifestContract,
	category: 'measurement',
	install: [
		{
			async: true,
			attributes: {
				crossorigin: 'anonymous',
				'data-api-url': '{{apiUrl}}',
				'data-client-id': '{{clientId}}',
				'data-track-errors': '{{trackErrors}}',
				'data-track-interactions': '{{trackInteractions}}',
				'data-track-outgoing-links': '{{trackOutgoingLinks}}',
				'data-track-web-vitals': '{{trackWebVitals}}',
				integrity: '{{integrity}}',
			},
			src: 'https://cdn.databuddy.cc/{{scriptFile}}',
			type: 'loadScript',
		},
	],
	onBeforeLoadGranted: [
		{
			ifUndefined: true,
			name: 'databuddyConfig',
			type: 'setGlobal',
			value: '{{configWhenGranted}}',
		},
		enableConfig,
	],
	onConsentDenied: [disableConfig, disableTracker],
	onConsentGranted: [
		{
			ifUndefined: false,
			name: 'databuddyConfig',
			type: 'setGlobal',
			value: '{{configWhenGranted}}',
		},
		enableConfig,
		enableTracker,
	],
	onLoadDenied: [disableTracker],
	onLoadGranted: [enableTracker],
	vendor: 'databuddy',
	vendorDetails: {
		homepageUrl: 'https://www.databuddy.cc/',
		legalName: 'Databuddy Analytics, Inc.',
		name: 'Databuddy',
		privacyPolicyUrl: 'https://www.databuddy.cc/privacy',
	},
} as const satisfies VendorManifest;

const databuddyAlwaysLoadManifest = {
	...databuddyManifest,
	alwaysLoad: true,
	onBeforeLoadDenied: [
		{
			ifUndefined: true,
			name: 'databuddyConfig',
			type: 'setGlobal',
			value: '{{configWhenDenied}}',
		},
		disableConfig,
	],
	onConsentDenied: [
		{
			ifUndefined: false,
			name: 'databuddyConfig',
			type: 'setGlobal',
			value: '{{configWhenDenied}}',
		},
		disableConfig,
		disableTracker,
	],
} as const satisfies VendorManifest;

export type DatabuddyLoadMode = 'after-consent' | 'always';

export interface DatabuddyConsentOptions {
	clientId: string;
	apiUrl?: string;
	version?: string;
	scriptUrl?: string;
	loadMode?: DatabuddyLoadMode;
	features?: DatabuddyFeatures;
	replay?: boolean | DatabuddyReplayOptions;
	configWhenGranted?: Record<string, unknown>;
	configWhenDenied?: Record<string, unknown>;
}

export interface DatabuddyFeatures {
	interactions?: boolean;
	webVitals?: boolean;
	errors?: boolean;
	outgoingLinks?: boolean;
}

export interface DatabuddyReplayOptions {
	maskText?: boolean;
	recordIframes?: boolean;
	scriptUrl?: string;
}

export const resolveDatabuddyManifest = function resolveDatabuddyManifest({
	apiUrl = defaultApiUrl,
	clientId,
	configWhenDenied,
	configWhenGranted,
	features = {},
	loadMode = 'after-consent',
	version,
}: Omit<DatabuddyConsentOptions, 'replay' | 'scriptUrl'>): ResolvedManifest {
	const trimmedVersion = trimToUndefined(version);
	const file = resolveCdnFile('databuddy', trimmedVersion);
	const manifest =
		loadMode === 'always' ? databuddyAlwaysLoadManifest : databuddyManifest;

	return getCompiledManifest(manifest, {
		apiUrl,
		clientId,
		configWhenDenied: configWhenDenied ?? {
			apiUrl,
			clientId,
			disabled: true,
		},
		configWhenGranted: configWhenGranted ?? {
			apiUrl,
			clientId,
			disabled: false,
		},
		integrity: file.integrity,
		scriptFile: file.name,
		trackErrors: booleanDataAttribute(features.errors),
		trackInteractions: booleanDataAttribute(features.interactions),
		trackOutgoingLinks: booleanDataAttribute(features.outgoingLinks),
		trackWebVitals: booleanDataAttribute(features.webVitals),
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'databuddy',
		{
			clientId: {
				example: 'db_1234567890abcdef',
				kind: 'id',
				label: 'Client ID',
				pattern: '^[A-Za-z0-9_-]{1,128}$',
				required: true,
			},
			loadMode: {
				default: 'after-consent',
				kind: 'enum',
				label: 'When to load the script',
				values: ['after-consent', 'always'],
			},
			version: {
				example: '2026-10-30.1',
				kind: 'id',
				label: 'Pinned release version',
				pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}[.][0-9]{1,6}$',
				required: false,
			},
		},
		resolveDatabuddyManifest
	);

interface ReplaySettings {
	apiUrl: string;
	clientId: string;
	integrity: string | undefined;
	maskText: boolean | undefined;
	recordIframes: boolean | undefined;
	scriptUrl: string;
}

const createReplayLoader = function createReplayLoader(
	settings: ReplaySettings
) {
	let element: HTMLScriptElement | undefined;

	return {
		start(info: ScriptCallbackInfo) {
			if (window.databuddyReplay || element?.isConnected) {
				return;
			}
			element = document.createElement('script');
			element.async = true;
			element.src = settings.scriptUrl;
			element.setAttribute('crossorigin', 'anonymous');
			if (settings.integrity) {
				element.setAttribute('integrity', settings.integrity);
			}
			element.setAttribute('data-api-url', settings.apiUrl);
			element.setAttribute('data-client-id', settings.clientId);
			const maskText = booleanDataAttribute(settings.maskText);
			if (maskText !== undefined) {
				element.setAttribute('data-mask-text', maskText);
			}
			const recordIframes = booleanDataAttribute(settings.recordIframes);
			if (recordIframes !== undefined) {
				element.setAttribute('data-record-iframes', recordIframes);
			}
			if (info.element?.nonce) {
				element.nonce = info.element.nonce;
			}
			document.head.appendChild(element);
		},
		stop() {
			element?.remove();
			element = undefined;
			if (typeof window !== 'undefined') {
				window.databuddyReplay?.stop();
			}
		},
	};
};

const createDatabuddyScript = function createDatabuddyScript(
	options: DatabuddyConsentOptions
): Script {
	const apiUrl = options.apiUrl ?? defaultApiUrl;
	const version = trimToUndefined(options.version);
	const customSrc = trimToUndefined(options.scriptUrl);
	const base = resolvedManifestToScript(
		resolveDatabuddyManifest({
			apiUrl,
			clientId: options.clientId,
			configWhenDenied: options.configWhenDenied,
			configWhenGranted: options.configWhenGranted,
			features: options.features,
			loadMode: options.loadMode,
			version,
		})
	);
	let script = withScriptUrl(base, customSrc);
	if (customSrc && script.attributes?.integrity) {
		const { integrity: _removed, ...restAttributes } = script.attributes;
		script = { ...script, attributes: restAttributes };
	}
	if (!options.replay) {
		return script;
	}

	const replayOptions = options.replay === true ? {} : options.replay;
	const replayOverride = trimToUndefined(replayOptions.scriptUrl);
	const replayFile = resolveCdnFile('replay', version);
	const replay = createReplayLoader({
		apiUrl,
		clientId: options.clientId,
		integrity: replayOverride ? undefined : replayFile.integrity,
		maskText: replayOptions.maskText,
		recordIframes: replayOptions.recordIframes,
		scriptUrl: replayOverride ?? replayFile.src,
	});

	return {
		...script,
		// oxlint-disable-next-line integrations/no-vendor-callbacks -- npm-only: session replay loads a second script
		onConsentChange(info) {
			script.onConsentChange?.(info);
			if (info.hasConsent) {
				replay.start(info);
			} else {
				replay.stop();
			}
		},
		onDispose(info) {
			script.onDispose?.(info);
			replay.stop();
		},
		onLoad(info) {
			script.onLoad?.(info);
			if (info.hasConsent) {
				replay.start(info);
			}
		},
	};
};

const reuseDatabuddyReplay = createScriptReuse<DatabuddyConsentOptions>();

export const databuddy = function databuddy(
	options: DatabuddyConsentOptions
): Script {
	const clientId = readId(options.clientId);
	if (clientId === undefined) {
		return skipMissingId('databuddy', 'clientId', {
			category: 'measurement',
			manifest: databuddyManifest,
		});
	}

	const configured = { ...options, clientId };
	return options.replay
		? reuseDatabuddyReplay(configured, createDatabuddyScript)
		: createDatabuddyScript(configured);
};
