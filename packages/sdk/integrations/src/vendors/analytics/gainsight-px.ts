import type { AllConsentNames, HasCondition, Script } from '@inth/sdk/engine';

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

export type GainsightPxValue =
	| string
	| number
	| boolean
	| null
	| GainsightPxValue[]
	| { [key: string]: GainsightPxValue };

export interface GainsightPxConfig {
	fullDomainCookie?: boolean;
	localStorageCookie?: boolean;
	usePOST?: boolean;
	htmlSanitization?: boolean;
	htmlSanitizationAllowedDomains?: string[];
	enableTag?: never;
	[key: string]: GainsightPxValue | undefined;
}

export interface GainsightPxIdentity {
	id: string;
	[attribute: string]: GainsightPxValue;
}

interface GainsightPxBaseOptions {
	/** Product/channel key from Administration > Products. */
	productKey: string;
	/** Gate for the whole SDK, including engagements. @default 'measurement' */
	category?: HasCondition<AllConsentNames>;
	/** JSON-serializable PX configuration, passed to `aptrinsic.c`. */
	config?: GainsightPxConfig;
	/** Complete loader URL override. */
	scriptUrl?: string;
}

type GainsightPxIdentityOptions =
	| {
			user: GainsightPxIdentity;
			account?: GainsightPxIdentity;
	  }
	| { user?: undefined; account?: undefined };

export type GainsightPxOptions = GainsightPxBaseOptions &
	GainsightPxIdentityOptions;

export const gainsightPxManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			ifUndefined: true,
			name: 'aptrinsic',
			properties: { c: '{{config}}', p: '{{productKey}}' },
			queue: { property: 'q' },
			queueFormat: 'arguments',
			type: 'defineStubFunction',
		},
		{
			async: true,
			src: 'https://web-sdk.aptrinsic.com/api/aptrinsic.js?a={{encodedProductKey}}',
			type: 'loadScript',
		},
	],
	onBeforeLoadDenied: [
		{
			args: ['config', 'enableTag', false],
			global: 'aptrinsic',
			type: 'callGlobal',
		},
		{ args: ['reset'], global: 'aptrinsic', type: 'callGlobal' },
	],
	onBeforeLoadGranted: [
		{
			args: ['config', 'enableTag', true],
			global: 'aptrinsic',
			type: 'callGlobal',
		},
	],
	onConsentDenied: [
		{
			args: ['config', 'enableTag', false],
			global: 'aptrinsic',
			type: 'callGlobal',
		},
		{ args: ['reset'], global: 'aptrinsic', type: 'callGlobal' },
	],
	onConsentGranted: [
		{
			args: ['config', 'enableTag', true],
			global: 'aptrinsic',
			type: 'callGlobal',
		},
	],
	persistAfterConsentRevoked: 'loaded',
	vendor: 'gainsight-px',
	vendorDetails: {
		homepageUrl: 'https://www.gainsight.com/product-experience/',
		legalName: 'Gainsight, Inc.',
		name: 'Gainsight PX',
		privacyPolicyUrl: 'https://www.gainsight.com/policy/privacy/',
	},
} as const satisfies VendorManifest;

export const resolveGainsightPxManifest = function resolveGainsightPxManifest({
	category = 'measurement',
	config,
	productKey,
	user,
	account,
}: Pick<
	GainsightPxOptions,
	'account' | 'category' | 'config' | 'productKey' | 'user'
>): ResolvedManifest {
	const base = getCompiledManifest(gainsightPxManifest, {
		category,
		config: { ...config, enableTag: true },
		encodedProductKey: encodeURIComponent(productKey),
		productKey,
	});
	if (!user) {
		return base;
	}
	const identifyArgs = account
		? ['identify', user, account]
		: ['identify', user];
	const identifyStep = {
		args: identifyArgs,
		global: 'aptrinsic',
		type: 'callGlobal' as const,
	};
	return {
		...base,
		onBeforeLoadGrantedSteps: [...base.onBeforeLoadGrantedSteps, identifyStep],
		onConsentGrantedSteps: [...base.onConsentGrantedSteps, identifyStep],
	};
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'gainsightPx',
		{
			productKey: {
				example: 'AP-PRODUCT-KEY-2',
				kind: 'id',
				label: 'Product key',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolveGainsightPxManifest
	);

/**
 * Loads Gainsight PX after consent, enables tracking on grant, and disables +
 * resets on revocation.
 *
 * @example gainsightPx({ productKey: 'AP-YOUR-PRODUCT-KEY' });
 * @see https://support.gainsight.com/PX/Install_and_Configure/Installation/Install_Gainsight_PX_for_Web_App
 */
export const gainsightPx = function gainsightPx(
	options: GainsightPxOptions
): Script {
	const category = options?.category ?? 'measurement';
	const productKey = readId(options?.productKey);
	if (!productKey) {
		return skipMissingId('gainsightPx', 'productKey', {
			category,
			manifest: gainsightPxManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveGainsightPxManifest({
				account: options.account,
				category,
				config: options.config,
				productKey,
				user: options.user,
			})
		),
		options.scriptUrl
	);
};
