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

interface GorgiasChatApi {
	init: () => Promise<unknown>;
	disableSegment: () => void;
}

declare global {
	interface Window {
		GorgiasChat?: GorgiasChatApi;
	}
}

export const gorgiasChatManifest = {
	...vendorManifestContract,
	category: 'functionality',
	install: [
		{
			async: true,
			attributes: { id: 'gorgias-chat-widget-install-v3' },
			src: 'https://config.gorgias.chat/bundle-loader/{{appKey}}',
			type: 'loadScript',
		},
	],
	target: 'body',
	vendor: 'gorgias',
	vendorDetails: {
		homepageUrl: 'https://www.gorgias.com/',
		legalName: 'Gorgias Inc.',
		name: 'Gorgias Chat',
		privacyPolicyUrl: 'https://www.gorgias.com/legal/privacy',
	},
} as const satisfies VendorManifest;

const gorgiasV2Manifest = {
	...gorgiasChatManifest,
	install: [
		{
			async: true,
			attributes: { id: 'gorgias-chat-widget-install-v2' },
			src: 'https://config.gorgias.chat/gorgias-chat-bundle-loader.js?applicationId={{appKey}}',
			type: 'loadScript',
		},
	],
} as const satisfies VendorManifest;

export interface GorgiasChatOptions {
	/** Public v3 app key, or the legacy v2 application ID from your snippet. */
	appKey: string;
	/** Installation snippet version. @default 3 */
	version?: 2 | 3 | '2' | '3';
}

export const resolveGorgiasChatManifest = function resolveGorgiasChatManifest({
	appKey,
	version = 3,
}: GorgiasChatOptions): ResolvedManifest {
	return getCompiledManifest(
		String(version) === '2' ? gorgiasV2Manifest : gorgiasChatManifest,
		{ appKey: encodeURIComponent(appKey) }
	);
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'gorgiasChat',
		{
			appKey: {
				example: '01J00000000000000000000000',
				kind: 'id',
				label: 'App key',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
			version: {
				default: '3',
				kind: 'enum',
				label: 'Snippet version',
				values: ['3', '2'],
			},
		},
		resolveGorgiasChatManifest
	);

/**
 * Loads Gorgias Chat only after functionality consent.
 * Keep reloadOnConsentRevoked enabled to unload the widget on revocation.
 *
 * @example gorgiasChat({ appKey: 'YOUR_GORGIAS_APP_KEY' });
 * @see https://docs.gorgias.com/en-US/customize-the-chat-widget-with-HTML-and-JavaScript-286032
 */
export const gorgiasChat = function gorgiasChat(
	options: GorgiasChatOptions
): Script {
	const appKey = readId(options?.appKey);
	if (appKey === undefined) {
		return skipMissingId('gorgiasChat', 'appKey', {
			category: 'functionality',
			manifest: gorgiasChatManifest,
		});
	}
	return resolvedManifestToScript(
		resolveGorgiasChatManifest({
			appKey,
			version: options.version,
		})
	);
};
