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
		MunchkinTracker?: { init: (...args: unknown[]) => void };
		Munchkin?: {
			init: (id: string, options?: Record<string, unknown>) => void;
			munchkinFunction?: (
				command: string,
				options?: Record<string, unknown>
			) => void;
			createTrackingCookie?: (force?: boolean) => void;
		};
	}
}

export const marketoManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			src: 'https://munchkin.marketo.net/munchkin.js',
			type: 'loadScript',
		},
	],
	onLoadGranted: [
		{
			args: ['{{munchkinId}}', '{{initOptions}}'],
			global: 'Munchkin',
			method: 'init',
			type: 'callGlobal',
		},
	],
	vendor: 'marketo',
	vendorDetails: {
		homepageUrl:
			'https://business.adobe.com/products/marketo/adobe-marketo.html',
		legalName: 'Adobe Inc.',
		name: 'Marketo Munchkin',
		privacyPolicyUrl: 'https://www.adobe.com/privacy/policy.html',
	},
} as const satisfies VendorManifest;

export interface MarketoMunchkinOptions {
	/** Munchkin account ID from Marketo's installation snippet. */
	munchkinId: string;
	/** Options passed to Munchkin.init, including cookieAnon and anonymizeIP. */
	initOptions?: Record<string, unknown>;
	/** Consent condition required before loading. @default 'marketing' */
	category?: Script['category'];
	/** Custom or proxied Munchkin loader URL. */
	scriptUrl?: string;
}

export const resolveMarketoMunchkinManifest =
	function resolveMarketoMunchkinManifest({
		category = 'marketing',
		initOptions,
		munchkinId,
	}: Omit<MarketoMunchkinOptions, 'scriptUrl'>): ResolvedManifest {
		return getCompiledManifest(marketoManifest, {
			category,
			initOptions: initOptions ?? {},
			munchkinId,
		});
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'marketoMunchkin',
		{
			munchkinId: {
				example: '123-ABC-456',
				kind: 'id',
				label: 'Munchkin account ID',
				pattern: '^[A-Za-z0-9-]+$',
				required: true,
			},
		},
		resolveMarketoMunchkinManifest
	);

/**
 * Loads and initializes Munchkin after marketing consent.
 *
 * Keep reloadOnConsentRevoked enabled. Munchkin has no documented runtime stop
 * API, and removing the tag cannot stop its listeners or clear its cookies.
 *
 * @example marketoMunchkin({ munchkinId: 'AAA-BBB-CCC' });
 * @see https://experienceleague.adobe.com/en/docs/marketo-developer/marketo/javascriptapi/leadtracking/lead-tracking
 */
export const marketoMunchkin = function marketoMunchkin(
	options: MarketoMunchkinOptions
): Script {
	const category = options?.category ?? 'marketing';
	const munchkinId = readId(options?.munchkinId);
	if (munchkinId === undefined) {
		return skipMissingId('marketoMunchkin', 'munchkinId', {
			category,
			manifest: marketoManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveMarketoMunchkinManifest({
				category,
				initOptions: options.initOptions,
				munchkinId,
			})
		),
		options.scriptUrl
	);
};
