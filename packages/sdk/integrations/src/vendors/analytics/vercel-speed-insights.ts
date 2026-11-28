import type { Script, ScriptCallbackInfo } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

export type VercelSpeedInsightsMode = 'auto' | 'development' | 'production';

export interface VercelSpeedInsightsEvent {
	type: 'vital';
	url: string;
	route?: string;
}

export type VercelSpeedInsightsBeforeSend = (
	event: VercelSpeedInsightsEvent
) => VercelSpeedInsightsEvent | null | undefined | false;

// `@vercel/speed-insights` declares `window.si` with its own type.
type SpeedInsightsWindow = Window & {
	si?: (action: 'beforeSend', handler: VercelSpeedInsightsBeforeSend) => void;
};

export const vercelSpeedInsightsManifest = {
	...vendorManifestContract,
	bootstrap: [
		{
			ifUndefined: true,
			name: 'siq',
			type: 'setGlobal',
			value: [],
		},
		{
			ifUndefined: true,
			name: 'si',
			queue: {
				global: 'siq',
			},
			queueFormat: 'array',
			type: 'defineStubFunction',
		},
	],
	category: 'measurement',
	install: [
		{
			attributes: {
				'data-dsn': '{{dsn}}',
				'data-endpoint': '{{endpoint}}',
				'data-sample-rate': '{{sampleRate}}',
				'data-sdkn': 'inth',
			},
			defer: true,
			src: 'https://va.vercel-scripts.com/v1/speed-insights/{{scriptFile}}',
			type: 'loadScript',
		},
	],
	vendor: 'vercel-speed-insights',
	vendorDetails: {
		homepageUrl: 'https://vercel.com/products/speed-insights',
		legalName: 'Vercel Inc.',
		name: 'Vercel Speed Insights',
		privacyPolicyUrl: 'https://vercel.com/legal/privacy-notice',
	},
} as const satisfies VendorManifest;

export interface VercelSpeedInsightsOptions {
	/** Project DSN for self-hosted or non-Vercel deployments. */
	dsn?: string;
	/** Preferred script mode. */
	mode?: VercelSpeedInsightsMode;
	/** Load Vercel's debug bundle when set to `true`. */
	debug?: boolean;
	/** Custom vitals endpoint. */
	endpoint?: string;
	/** Custom loader URL. */
	scriptUrl?: string;
	/** Share of page loads that report, from `0` to `1`. @default 1 */
	sampleRate?: number;
	/** Edits or drops reports while measurement is allowed. */
	beforeSend?: VercelSpeedInsightsBeforeSend;
}

const getSampleRateAttribute = function getSampleRateAttribute(
	sampleRate: number | undefined
): string | undefined {
	if (sampleRate === undefined) {
		return undefined;
	}
	if (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1) {
		throw new TypeError(
			'vercelSpeedInsights: sampleRate must be a number from 0 to 1'
		);
	}
	return String(sampleRate);
};

export const resolveVercelSpeedInsightsManifest =
	function resolveVercelSpeedInsightsManifest({
		debug,
		dsn,
		endpoint,
		mode,
		sampleRate,
	}: Omit<
		VercelSpeedInsightsOptions,
		'beforeSend' | 'scriptUrl'
	>): ResolvedManifest {
		return getCompiledManifest(vercelSpeedInsightsManifest, {
			dsn: trimToUndefined(dsn),
			endpoint: trimToUndefined(endpoint),
			sampleRate: getSampleRateAttribute(sampleRate),
			scriptFile:
				mode === 'development' || debug ? 'script.debug.js' : 'script.js',
		});
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'vercelSpeedInsights',
		{
			debug: {
				default: false,
				kind: 'boolean',
				label: 'Load the debug bundle',
			},
			dsn: {
				example: 'prj_AbC123dEf456',
				kind: 'id',
				label: 'Project DSN',
				pattern: '^[A-Za-z0-9_-]+$',
				required: false,
			},
			sampleRate: {
				example: 0.5,
				kind: 'number',
				label: 'Share of page loads that report',
				max: 1,
				min: 0,
				required: false,
			},
		},
		resolveVercelSpeedInsightsManifest
	);

const withBeforeSend = function withBeforeSend(
	script: Script,
	beforeSend: VercelSpeedInsightsBeforeSend
): Script {
	let hasConsent = false;
	const gate: VercelSpeedInsightsBeforeSend = (event) =>
		hasConsent ? beforeSend(event) : null;
	const applyConsent = ({ hasConsent: allowed }: ScriptCallbackInfo): void => {
		hasConsent = allowed;
		(window as SpeedInsightsWindow).si?.('beforeSend', gate);
	};
	const { onBeforeLoad, onConsentChange } = script;
	return {
		...script,
		// oxlint-disable-next-line integrations/no-vendor-callbacks -- npm-only: wraps the site's beforeSend function
		onBeforeLoad(info) {
			onBeforeLoad?.(info);
			applyConsent(info);
		},
		onConsentChange(info) {
			onConsentChange?.(info);
			applyConsent(info);
		},
		onDispose() {
			hasConsent = false;
		},
		serverStart: undefined,
	};
};

/**
 * Creates a Vercel Speed Insights script.
 *
 * @see https://vercel.com/docs/speed-insights
 * @throws {TypeError} When `sampleRate` is not a number from 0 to 1.
 * @example vercelSpeedInsights({ sampleRate: 0.5 });
 */
export const vercelSpeedInsights = function vercelSpeedInsights({
	beforeSend,
	scriptUrl,
	...options
}: VercelSpeedInsightsOptions = {}): Script {
	const script = withScriptUrl(
		resolvedManifestToScript(resolveVercelSpeedInsightsManifest(options)),
		scriptUrl
	);
	return beforeSend ? withBeforeSend(script, beforeSend) : script;
};
