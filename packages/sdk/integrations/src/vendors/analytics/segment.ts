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
import { withScriptUrl } from '../_shared/script-url.model';

/**
 * Public Segment Analytics.js API exposed on `window.analytics`.
 *
 * Use this interface when interacting with Segment calls queued before or after
 * the client library is fully initialized.
 *
 * @example
 * ```ts
 * window.analytics.track('Signup', { plan: 'pro' });
 * ```
 */
export interface SegmentApi {
	/**
	 * Queues an event tracking call.
	 *
	 * @remarks
	 * Calls are queued until Analytics.js initializes.
	 *
	 * @example
	 * ```ts
	 * window.analytics.track('Signup', { plan: 'pro' });
	 * ```
	 */
	track: (event: string, properties?: Record<string, unknown>) => void;
	/**
	 * Queues a page tracking call.
	 *
	 * @remarks
	 * If no name is passed, Segment infers the current page context.
	 *
	 * @example
	 * ```ts
	 * window.analytics.page('Pricing');
	 * ```
	 */
	page: (name?: string, properties?: Record<string, unknown>) => void;
	/**
	 * Queues a user identification call.
	 *
	 * @remarks
	 * Ensure the client is initialized and use a stable `userId` to avoid
	 * fragmented user profiles.
	 *
	 * @example
	 * ```ts
	 * window.analytics.identify('user_123', { email: 'dev@example.com' });
	 * ```
	 */
	identify: (
		userId: string,
		traits?: Record<string, unknown>,
		options?: Record<string, unknown>
	) => void;
	/**
	 * Queues a group association call for account-level analytics.
	 *
	 * @example
	 * ```ts
	 * window.analytics.group('acme-inc', { plan: 'enterprise' });
	 * ```
	 */
	group: (
		groupId: string,
		traits?: Record<string, unknown>,
		options?: Record<string, unknown>
	) => void;
	/**
	 * Queues a user alias call to merge identities.
	 *
	 * @param userId - New canonical user identifier.
	 * @param previousId - Optional previous anonymous or legacy identifier.
	 *
	 * @remarks
	 * Use `previousId` only when linking an existing anonymous identity to the
	 * new `userId`.
	 *
	 * @example
	 * ```ts
	 * window.analytics.alias('user_123', 'anon_456');
	 * ```
	 */
	alias: (
		userId: string,
		previousId?: string,
		options?: Record<string, unknown>
	) => void;
	/**
	 * Queues a reset call that clears current user identity state.
	 *
	 * @example
	 * ```ts
	 * window.analytics.reset();
	 * ```
	 */
	reset: () => void;
}

declare global {
	interface Window {
		analytics?: SegmentApi;
	}
}

/**
 * Segment vendor manifest.
 *
 * Uses Segment's standard `window.analytics` queue shape and optionally queues
 * the initial `page()` call before the bundle loads.
 */
export const segmentManifest = {
	...vendorManifestContract,
	bootstrap: [
		{
			ifUndefined: true,

			name: 'analytics',
			type: 'setGlobal',
			value: [],
		},
		{
			methods: ['track', 'page', 'identify', 'group', 'alias', 'reset'],

			target: 'analytics',
			type: 'defineQueueMethods',
		},
	],
	category: 'measurement',
	install: [
		{
			path: ['analytics', '_loadOptions'],
			type: 'setGlobalPath',
			value: '{{loadOptions}}',
		},
		{
			global: 'analytics',
			method: 'page',

			type: 'callGlobal',
		},
		{
			async: true,

			src: 'https://cdn.segment.com/analytics.js/v1/{{writeKey}}/analytics.min.js',
			type: 'loadScript',
		},
	],
	vendor: 'segment',
	vendorDetails: {
		homepageUrl: 'https://www.twilio.com/en-us/segment',
		legalName: 'Twilio Inc.',
		name: 'Segment',
		privacyPolicyUrl: 'https://www.twilio.com/en-us/legal/privacy',
	},
} as const satisfies VendorManifest;

export interface SegmentOptions {
	/** Options consumed by Analytics.js on initialization. */
	loadOptions?: Record<string, unknown>;
	/** Your Segment write key. */
	writeKey: string;
	/** Queue the initial `analytics.page()` call during setup. */
	trackPageView?: boolean;
	/** Optional full loader URL override. */
	scriptUrl?: string;
}

/**
 * Builds the serializable manifest behind {@link segment}.
 */
export const resolveSegmentManifest = function resolveSegmentManifest({
	writeKey,
	loadOptions = {},
	trackPageView = true,
}: Omit<SegmentOptions, 'scriptUrl'>): ResolvedManifest {
	let manifest: VendorManifest = segmentManifest;
	if (!trackPageView) {
		manifest = {
			...segmentManifest,
			install: segmentManifest.install.filter(
				(step) =>
					!(
						step.type === 'callGlobal' &&
						step.global === 'analytics' &&
						step.method === 'page'
					)
			),
		} satisfies VendorManifest;
	}

	return getCompiledManifest(manifest, { loadOptions, writeKey });
};

/**
 * What the Inth server may set for this vendor. The npm helper calls the same
 * resolver; its other options stay npm-only. Marked pure so a bundler drops
 * it from an npm bundle that never reads it.
 */
export const remote =
	/* @__PURE__ */
	defineRemote(
		'segment',
		{
			trackPageView: {
				default: true,
				kind: 'boolean',
				label: 'Track page views',
			},
			writeKey: {
				example: 'AbCdEfGhIjKlMnOpQrStUvWxYz012345',
				kind: 'id',
				label: 'Write key',
				pattern: '^[A-Za-z0-9]+$',
				required: true,
			},
		},
		resolveSegmentManifest
	);

/**
 * Creates a Segment Analytics.js script.
 *
 * @remarks When `writeKey` is missing or blank, the helper logs
 *   `segment: missing or invalid writeKey` with `console.error` and
 *   returns a script that never loads.
 */
export const segment = function segment({
	scriptUrl,
	...options
}: SegmentOptions): Script {
	const writeKey = readId(options.writeKey);
	if (writeKey === undefined) {
		return skipMissingId('segment', 'writeKey', {
			category: 'measurement',
			manifest: segmentManifest,
		});
	}

	return withScriptUrl(
		resolvedManifestToScript(resolveSegmentManifest({ ...options, writeKey })),
		scriptUrl
	);
};
