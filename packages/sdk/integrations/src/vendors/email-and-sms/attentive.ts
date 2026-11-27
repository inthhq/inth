import type { Script } from '@inth/sdk/engine';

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
import { withScriptUrl } from '../_shared/script-url.model';

export const attentiveTagManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			src: 'https://cdn.attn.tv/{{sitePath}}/dtag.js',
			type: 'loadScript',
		},
	],
	persistAfterConsentRevoked: true,
	target: 'body',
	vendor: 'attentive',
	vendorDetails: {
		homepageUrl: 'https://www.attentive.com/',
		legalName: 'Attentive Mobile Inc.',
		name: 'Attentive',
		privacyPolicyUrl: 'https://www.attentive.com/legal/privacy',
	},
} as const satisfies VendorManifest;

export interface AttentiveTagOptions {
	/** Site slug supplied by Attentive, without the domain or /dtag.js suffix. */
	siteSlug: string;
	/** Consent condition required before loading. @default 'marketing' */
	category?: Script['category'];
	/** Exact tag URL supplied by Attentive or a proxy. */
	scriptUrl?: string;
}

export const resolveAttentiveTagManifest =
	function resolveAttentiveTagManifest({
		category = 'marketing',
		siteSlug,
	}: Pick<AttentiveTagOptions, 'category' | 'siteSlug'>): ResolvedManifest {
		return getCompiledManifest(attentiveTagManifest, {
			category,
			sitePath: encodeURIComponent(siteSlug),
		});
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'attentiveTag',
		{
			siteSlug: {
				example: 'acmestore',
				kind: 'id',
				label: 'Site slug',
				pattern: '^[A-Za-z0-9_-]+$',
				required: true,
			},
		},
		resolveAttentiveTagManifest
	);

/**
 * Loads Attentive's tag at the end of body after consent.
 * Keep reloadOnConsentRevoked enabled. Removing the tag does not stop the SDK.
 * @example attentiveTag({ siteSlug: 'YOUR_SITE' });
 * @see https://help.attentive.com/hc/en-us/articles/10905920909460-The-Attentive-tag
 */
export const attentiveTag = function attentiveTag(
	options: AttentiveTagOptions
): Script {
	const siteSlug = readId(options?.siteSlug);
	const skipped = {
		category: options?.category ?? 'marketing',
		manifest: attentiveTagManifest,
	};
	if (!siteSlug) {
		return skipMissingId('attentiveTag', 'siteSlug', skipped);
	}
	if (!/^[\w-]+$/u.test(siteSlug)) {
		return skipScript(
			'attentiveTag: invalid siteSlug, use the single site slug from Attentive',
			skipped
		);
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveAttentiveTagManifest({
				category: options.category,
				siteSlug,
			})
		),
		options.scriptUrl
	);
};
