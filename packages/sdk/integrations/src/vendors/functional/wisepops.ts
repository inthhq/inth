import type { AllConsentNames, HasCondition, Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import {
	runtimeTimestampValue,
	vendorManifestContract,
} from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { trimToUndefined } from '../_shared/script-url.model';

declare global {
	interface Window {
		wisepops?: ((...args: unknown[]) => void) & {
			l?: number;
			q?: IArguments[];
		};
	}
}

export const wisepopsManifest = {
	...vendorManifestContract,
	bootstrap: [
		{
			name: 'wisepops',
			properties: { l: runtimeTimestampValue },
			queue: { property: 'q' },
			queueFormat: 'arguments',
			type: 'defineStubFunction',
		},
	],
	category: '{{category}}',
	install: [
		{
			args: ['options', '{{runtimeOptions}}'],
			global: 'wisepops',
			type: 'callGlobal',
		},
		{
			defer: true,
			src: 'https://wisepops.net/loader.js?v=3&h={{siteId}}',
			type: 'loadScript',
		},
	],
	onLoadGranted: [
		{
			args: ['consent', 'granted'],
			global: 'wisepops',
			type: 'callGlobal',
		},
	],
	vendor: 'wisepops',
	vendorDetails: {
		homepageUrl: 'https://wisepops.com/',
		legalName: 'Wisepops SAS',
		name: 'Wisepops',
		privacyPolicyUrl: 'https://wisepops.com/privacy-policy',
	},
} as const satisfies VendorManifest;

export interface WisepopsRuntimeOptions {
	/** Automatic pageview tracking. @default 'url' */
	autoPageview?: 'url' | 'init' | false;
	/** Use localStorage instead of cookies. @default false */
	browserStorage?: boolean;
	/** Maximum size of each Wisepops cookie, in bytes. */
	cookieMaxSize?: number;
}

export interface WisepopsOptions {
	/** Public site identifier from the setup snippet's `h` URL parameter. */
	siteId: string;
	/** Consent condition required before any Wisepops setup. @default 'marketing' */
	category?: HasCondition<AllConsentNames>;
	/** Documented runtime options. The helper always sets `defaultConsent: 'denied'`. */
	options?: WisepopsRuntimeOptions;
	/** CSP nonce for the Inth-managed loader element. */
	nonce?: string;
}

export const resolveWisepopsManifest = function resolveWisepopsManifest({
	category = 'marketing',
	options,
	siteId,
}: Omit<WisepopsOptions, 'nonce'>): ResolvedManifest {
	return getCompiledManifest(wisepopsManifest, {
		category,
		runtimeOptions: {
			...options,
			defaultConsent: 'denied',
		},
		siteId: encodeURIComponent(siteId),
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'wisepops',
		{
			siteId: {
				example: 'abc123def456',
				kind: 'id',
				label: 'Site ID',
				pattern: '^[A-Za-z0-9_-]+$',
				required: true,
			},
		},
		resolveWisepopsManifest
	);

/**
 * Creates a Wisepops script gated on marketing consent by default.
 *
 * Keep `reloadOnConsentRevoked` enabled. Wisepops cannot revoke cookie consent
 * programmatically, and removing the loader cannot stop an SDK that has run.
 *
 * @example wisepops({ siteId: 'YOUR_WISEPOPS_SITE_ID' });
 * @see https://support.wisepops.com/en/articles/9975472-how-to-add-wisepops-to-a-custom-website
 * @see https://support.wisepops.com/en/articles/12679556-cookie-consent-mode
 */
export const wisepops = function wisepops(options: WisepopsOptions): Script {
	const category = options?.category ?? 'marketing';
	const siteId = readId(options?.siteId);
	if (siteId === undefined) {
		return skipMissingId('wisepops', 'siteId', {
			category,
			manifest: wisepopsManifest,
		});
	}

	const script = resolvedManifestToScript(
		resolveWisepopsManifest({
			category,
			options: options.options,
			siteId,
		})
	);
	const nonce = trimToUndefined(options.nonce);
	return nonce ? { ...script, nonce } : script;
};
