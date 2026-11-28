import type { AllConsentNames, HasCondition, Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import {
	readId,
	skipMissingId,
	skipScript,
} from '../_shared/required-id.model';
import { httpsScriptUrl, withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		klaviyo?: Record<string, (...args: unknown[]) => unknown>;
		_klOnsite?: unknown[];
	}
}

/**
 * Klaviyo.js loader and onsite object.
 *
 * Klaviyo serves signup forms and Active on Site tracking from the same
 * account-keyed bundle, and the bundle has no feature-level consent switch,
 * so the whole bundle waits for the configured category condition.
 *
 * The bootstrap installs the `klaviyo` object from Klaviyo's "load the
 * klaviyo object" snippet when the page has none. Calls made before
 * Klaviyo.js loads are queued on `_klOnsite`, and each returns a promise the
 * bundle resolves when it replays the call.
 */
export const klaviyoManifest = {
	...vendorManifestContract,
	bootstrap: [
		{ name: 'klaviyo', queue: '_klOnsite', type: 'defineQueueProxy' },
	],
	category: '{{category}}',
	install: [
		{
			async: true,
			src: 'https://static.klaviyo.com/onsite/js/{{publicApiKey}}/klaviyo.js',
			type: 'loadScript',
		},
	],
	vendor: 'klaviyo',
	vendorDetails: {
		homepageUrl: 'https://www.klaviyo.com/',
		legalName: 'Klaviyo, Inc.',
		name: 'Klaviyo',
		privacyPolicyUrl:
			'https://privacy.klaviyo.com/policies/?name=klaviyo-privacy-policy',
	},
} as const satisfies VendorManifest;

/**
 * How much of Klaviyo's onsite bundle the helper allows.
 *
 * - `full` loads forms and person-level web tracking.
 * - `forms-only` sets Klaviyo's `__kla_off` opt-out cookie before the bundle
 *   runs, so forms still render but Klaviyo stops web tracking.
 */
export type KlaviyoMode = 'full' | 'forms-only';

export interface KlaviyoOptions {
	/**
	 * Six-character public API key, also called the site ID, from
	 * **Settings > Account > API keys** in Klaviyo. Never pass a private key
	 * (`pk_...`).
	 * @example `'AbC123'`
	 */
	publicApiKey: string;

	/**
	 * Which part of the onsite bundle to allow.
	 * @default 'full'
	 */
	mode?: KlaviyoMode;

	/**
	 * Consent condition that must hold before Klaviyo.js loads.
	 *
	 * Defaults to `{ and: ['marketing', 'measurement'] }` in `full` mode and
	 * `'marketing'` in `forms-only` mode.
	 */
	category?: HasCondition<AllConsentNames>;

	/**
	 * HTTPS URL that serves Klaviyo.js, such as a first-party proxy.
	 * @default `https://static.klaviyo.com/onsite/js/<publicApiKey>/klaviyo.js`
	 */
	scriptUrl?: string;
}

const PUBLIC_API_KEY_PATTERN = /^[A-Za-z0-9]{6}$/u;

const DEFAULT_CATEGORIES = {
	'forms-only': 'marketing',
	full: { and: ['marketing', 'measurement'] },
} as const satisfies Record<KlaviyoMode, HasCondition<AllConsentNames>>;

/** Describes what is wrong with a non-blank public API key, if anything. */
const getPublicApiKeyProblem = function getPublicApiKeyProblem(
	key: string
): string | undefined {
	if (key.startsWith('pk_')) {
		return 'klaviyo: publicApiKey received a private API key. Use the six-character public API key from Settings > Account > API keys, and revoke the exposed private key';
	}

	if (!PUBLIC_API_KEY_PATTERN.test(key)) {
		return 'klaviyo: publicApiKey must be the six-character public API key from Settings > Account > API keys';
	}

	return undefined;
};

/**
 * Klaviyo.js in forms-only mode. Klaviyo.js reads the `__kla_off` opt-out
 * cookie when it starts, so the bootstrap sets it before the loader runs.
 */
export const klaviyoFormsOnlyManifest = {
	...klaviyoManifest,
	bootstrap: [
		{ cookie: '__kla_off=true; path=/; SameSite=Lax', type: 'setCookie' },
		...klaviyoManifest.bootstrap,
	],
} as const satisfies VendorManifest;

/**
 * Builds the serializable manifest behind {@link klaviyo}. The key must
 * already be a trimmed six-character public API key.
 */
export const resolveKlaviyoManifest = function resolveKlaviyoManifest({
	publicApiKey,
	mode = 'full',
	category = DEFAULT_CATEGORIES[mode],
}: Omit<KlaviyoOptions, 'scriptUrl'>): ResolvedManifest {
	return getCompiledManifest(
		mode === 'forms-only' ? klaviyoFormsOnlyManifest : klaviyoManifest,
		{ category, publicApiKey }
	);
};

/**
 * What the Inth server may set for this vendor. The npm helper calls the same
 * resolver; a custom consent condition and `scriptUrl` stay npm-only. Marked
 * pure so a bundler drops it from an npm bundle that never reads it.
 */
export const remote =
	/* @__PURE__ */
	defineRemote(
		'klaviyo',
		{
			mode: {
				default: 'full',
				kind: 'enum',
				label: 'Mode',
				values: ['full', 'forms-only'],
			},
			publicApiKey: {
				example: 'AbC123',
				kind: 'id',
				label: 'Public API key',
				pattern: '^[A-Za-z0-9]{6}$',
				required: true,
			},
		},
		resolveKlaviyoManifest
	);

/**
 * Creates a Klaviyo onsite script.
 *
 * By default Klaviyo.js loads only once both marketing and measurement are
 * allowed, because the bundle serves signup forms and behaviour tracking
 * together. The helper sends no `identify` or `track` calls of its own.
 *
 * @throws {Error} When `mode` is not `'full'` or `'forms-only'`, or
 *   `scriptUrl` is not an https URL.
 * @remarks When `publicApiKey` is missing, blank, or not a six-character
 *   public API key, the helper logs the problem with `console.error` and
 *   returns a script that never loads.
 *
 * @example
 * ```ts
 * import { klaviyo } from '@inth/integrations/klaviyo';
 *
 * klaviyo({ publicApiKey: 'AbC123' });
 * ```
 *
 * @see https://help.klaviyo.com/hc/en-us/articles/115005076767
 */
export const klaviyo = function klaviyo(options: KlaviyoOptions): Script {
	const mode = options.mode ?? 'full';
	if (mode !== 'full' && mode !== 'forms-only') {
		throw new Error("klaviyo: mode must be 'full' or 'forms-only'");
	}
	const category = options.category ?? DEFAULT_CATEGORIES[mode];

	const publicApiKey = readId(options?.publicApiKey);
	if (publicApiKey === undefined) {
		return skipMissingId('klaviyo', 'publicApiKey', {
			category,
			manifest: klaviyoManifest,
		});
	}
	const problem = getPublicApiKeyProblem(publicApiKey);
	if (problem !== undefined) {
		return skipScript(problem, { category, manifest: klaviyoManifest });
	}

	return withScriptUrl(
		resolvedManifestToScript(
			resolveKlaviyoManifest({ category, mode, publicApiKey })
		),
		httpsScriptUrl('klaviyo', options.scriptUrl)
	);
};
