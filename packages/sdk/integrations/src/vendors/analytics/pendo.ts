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

declare global {
	interface Window {
		pendo?: {
			_q?: unknown[][];
			initialize: (options: Record<string, unknown>) => void;
			stopSendingEvents: () => void;
			startSendingEvents: () => void;
			isSendingEvents?: () => boolean;
		};
	}
}

export const pendoManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			src: 'https://cdn.pendo.io/agent/static/{{apiKeyPath}}/pendo.js',
			type: 'loadScript',
		},
	],
	onConsentDenied: [
		{ global: 'pendo', method: 'stopSendingEvents', type: 'callGlobal' },
	],
	onConsentGranted: [
		{ global: 'pendo', method: 'startSendingEvents', type: 'callGlobal' },
	],
	onLoadGranted: [
		{
			args: ['{{initializeOptions}}'],
			global: 'pendo',
			method: 'initialize',
			type: 'callGlobal',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'pendo',
	vendorDetails: {
		homepageUrl: 'https://www.pendo.io/',
		legalName: 'Pendo.io, Inc.',
		name: 'Pendo',
		privacyPolicyUrl: 'https://www.pendo.io/legal/privacy-policy/',
	},
} as const satisfies VendorManifest;

export interface PendoOptions {
	/** Public Pendo application key. */
	apiKey: string;
	/** Visitor metadata passed to initialize. */
	visitor?: Record<string, unknown>;
	/** Account metadata passed to initialize. */
	account?: Record<string, unknown>;
	/** SDK initialization options, including disableCookies and excludeAllText. */
	initializeOptions?: Record<string, unknown>;
	/** Consent condition required before loading. @default 'measurement' */
	category?: Script['category'];
	/** Custom, regional or proxied agent URL. */
	scriptUrl?: string;
}

export const resolvePendoManifest = function resolvePendoManifest({
	account,
	apiKey,
	category = 'measurement',
	initializeOptions,
	visitor,
}: Omit<PendoOptions, 'scriptUrl'>): ResolvedManifest {
	const options: Record<string, unknown> = { ...initializeOptions };
	if (visitor) {
		options.visitor = visitor;
	}
	if (account) {
		options.account = account;
	}
	return getCompiledManifest(pendoManifest, {
		apiKeyPath: encodeURIComponent(apiKey),
		category,
		initializeOptions: options,
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'pendo',
		{
			apiKey: {
				example: '0123abcd-4567-89ef-0123-456789abcdef',
				kind: 'id',
				label: 'API key',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolvePendoManifest
	);

/**
 * Initializes Pendo after consent and stops/resumes event sending on consent changes.
 *
 * @example pendo({ apiKey: 'YOUR_API_KEY', visitor: { id: 'VISITOR_ID' } });
 * @see https://web-sdk.pendo.io/public/events
 */
export const pendo = function pendo(options: PendoOptions): Script {
	const apiKey = readId(options?.apiKey);
	if (!apiKey) {
		return skipMissingId('pendo', 'apiKey', {
			category: options?.category ?? 'measurement',
			manifest: pendoManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolvePendoManifest({
				account: options.account,
				apiKey,
				category: options.category,
				initializeOptions: options.initializeOptions,
				visitor: options.visitor,
			})
		),
		options.scriptUrl
	);
};
