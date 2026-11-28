import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { resolveScriptUrl, trimToUndefined } from '../_shared/script-url.model';

/**
 * Microsoft Clarity Consent V2 storage state.
 *
 * Clarity accepts string consent values instead of booleans for its granular
 * `ad_Storage` and `analytics_Storage` channels.
 */
export type ClarityConsentState = 'granted' | 'denied';

/**
 * Consent V2 payload sent to Microsoft Clarity.
 *
 * Inth maps `marketing` consent to `ad_Storage` and `measurement` consent to
 * `analytics_Storage`.
 */
export interface ClarityConsentV2Payload {
	ad_Storage: ClarityConsentState;
	analytics_Storage: ClarityConsentState;
}

/**
 * Optional boot-time consent override accepted by the Clarity helper.
 *
 * Booleans apply the same value to both Clarity Consent V2 channels. Object
 * values may use Clarity keys or Inth category aliases and are merged over the
 * current Inth consent state.
 */
export type ClarityConsentValue =
	| boolean
	| Partial<
			Record<
				| keyof ClarityConsentV2Payload
				| 'ad_storage'
				| 'analytics_storage'
				| 'marketing'
				| 'measurement'
				| 'analytics',
				ClarityConsentState | boolean
			>
	  >;

interface ClarityFunction {
	(command: 'consent', value?: boolean): void;
	(command: 'consentv2', value: ClarityConsentV2Payload): void;
	(command: 'event' | 'upgrade', value: string): void;
	(command: 'identify', id: string, session?: string, page?: string): unknown;
	(command: 'set', key: string, value: string | string[]): void;
	(command: 'start', options?: Record<string, unknown>): void;
	(command: string, ...args: unknown[]): unknown;
}

declare global {
	interface Window {
		clarity?: ClarityFunction & {
			q?: unknown[][];
		};
	}
}

const toClarityConsentState = function toClarityConsentState(
	value: unknown
): ClarityConsentState | undefined {
	if (value === true) {
		return 'granted';
	}

	if (value === false) {
		return 'denied';
	}

	if (typeof value !== 'string') {
		return undefined;
	}

	const normalized = value.toLowerCase();
	if (normalized === 'granted' || normalized === 'true') {
		return 'granted';
	}

	if (normalized === 'denied' || normalized === 'false') {
		return 'denied';
	}

	return undefined;
};

const getConsentValue = function getConsentValue(
	value: Record<string, unknown>,
	keys: string[]
): ClarityConsentState | undefined {
	for (const key of keys) {
		const consent = toClarityConsentState(value[key]);
		if (consent) {
			return consent;
		}
	}

	return undefined;
};

/**
 * The Consent V2 values `defaultConsent` sets, over the ones Inth's consent
 * state gives.
 *
 * @internal
 */
const getClarityConsentDefaults = function getClarityConsentDefaults(
	defaultConsent: ClarityConsentValue | undefined
): Partial<ClarityConsentV2Payload> | undefined {
	if (defaultConsent === undefined) {
		return undefined;
	}

	const booleanConsent = toClarityConsentState(defaultConsent);
	if (booleanConsent) {
		return {
			ad_Storage: booleanConsent,
			analytics_Storage: booleanConsent,
		};
	}

	if (defaultConsent === null || typeof defaultConsent !== 'object') {
		return undefined;
	}

	const adStorage = getConsentValue(defaultConsent, [
		'ad_Storage',
		'ad_storage',
		'marketing',
	]);
	const analyticsStorage = getConsentValue(defaultConsent, [
		'analytics_Storage',
		'analytics_storage',
		'measurement',
		'analytics',
	]);
	return {
		...(adStorage && { ad_Storage: adStorage }),
		...(analyticsStorage && { analytics_Storage: analyticsStorage }),
	};
};

/**
 * Microsoft Clarity vendor manifest.
 *
 * Seeds the global queue stub before loading the vendor bundle and uses
 * Clarity's Consent V2 API for granular analytics and ad storage transitions.
 * A vendor the subject turned off is told nothing is granted, whatever the
 * category state or the configured default says.
 */
export const clarityManifest = {
	...vendorManifestContract,
	bootstrap: [
		{
			ifUndefined: true,

			name: 'clarity',
			queue: {
				property: 'q',
			},
			queueFormat: 'array',
			type: 'defineStubFunction',
		},
	],
	category: 'measurement',
	consentMapping: {
		marketing: ['ad_Storage'],
		measurement: ['analytics_Storage'],
	},
	consentSignal: 'clarity',
	consentSignalDefaults: '{{consentDefaults}}',
	install: [
		{
			async: true,

			// oxlint-disable-next-line integrations/fixed-script-host -- npm-only: the site's scriptUrl option can set the whole URL
			src: '{{scriptUrl}}',
			type: 'loadScript',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'microsoft-clarity',
	vendorDetails: {
		homepageUrl: 'https://clarity.microsoft.com/',
		legalName: 'Microsoft Corporation',
		name: 'Microsoft Clarity',
		privacyPolicyUrl: 'https://www.microsoft.com/privacy/privacystatement',
	},
} as const satisfies VendorManifest;

export interface ClarityOptions {
	/**
	 * Your Microsoft Clarity project ID.
	 * @example `abcdef1234`
	 */
	id: string;

	/**
	 * Optional initial Consent V2 value queued before the script loads.
	 *
	 * By default, Inth maps `measurement` to `analytics_Storage` and `marketing`
	 * to `ad_Storage`. Pass this only when boot-time consent must override the
	 * current Inth consent state.
	 */
	defaultConsent?: ClarityConsentValue;

	/** Clarity loader URL. */
	scriptUrl?: string;
}

/**
 * Builds the serializable manifest behind {@link clarity}. Needs `id` or a
 * `scriptUrl` override.
 */
export const resolveClarityManifest = function resolveClarityManifest({
	id,
	defaultConsent,
	scriptUrl,
}: ClarityOptions): ResolvedManifest {
	return getCompiledManifest(clarityManifest, {
		consentDefaults: getClarityConsentDefaults(defaultConsent),
		scriptUrl: resolveScriptUrl(scriptUrl, `https://www.clarity.ms/tag/${id}`),
	});
};

/**
 * What the Inth server may set for this vendor. The npm helper calls the same
 * resolver; its other options stay npm-only. Marked pure so a bundler drops
 * it from an npm bundle that never reads it.
 */
export const remote =
	/* @__PURE__ */
	defineRemote(
		'microsoft-clarity',
		{
			id: {
				example: 'abcdef1234',
				kind: 'id',
				label: 'Project ID',
				pattern: '^[A-Za-z0-9]+$',
				required: true,
			},
		},
		resolveClarityManifest
	);

/**
 * Creates a Microsoft Clarity script.
 *
 * @remarks When `id` is missing or blank and no `scriptUrl` override is set, the helper logs
 *   `clarity: missing or invalid id` with `console.error` and
 *   returns a script that never loads.
 */
export const clarity = function clarity(options: ClarityOptions): Script {
	const scriptUrl = trimToUndefined(options.scriptUrl);
	const normalizedId = readId(options.id);
	if (scriptUrl === undefined && normalizedId === undefined) {
		return skipMissingId('clarity', 'id', {
			category: 'measurement',
			manifest: clarityManifest,
		});
	}

	return resolvedManifestToScript(
		resolveClarityManifest({ ...options, id: normalizedId ?? '', scriptUrl })
	);
};
