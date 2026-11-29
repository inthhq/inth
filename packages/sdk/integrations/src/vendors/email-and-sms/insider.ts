import type { AllConsentNames, HasCondition, Script } from '@inth/sdk/engine';

import { compileManifest } from '../../engine/compile-manifest';
import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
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

/** Product data required by Insider's product page push. */
export interface InsiderProduct {
	/** Unique product ID. */
	id: string;
	name: string;
	/** Product category hierarchy. */
	taxonomy: string[];
	/** Price before discounts. */
	unit_price: number;
	/** Current unit price. */
	unit_sale_price: number;
	/** Product page URL. */
	url: string;
	product_image_url: string;
	stock?: number;
	/** Selected color. */
	color?: string;
	/** Selected size. */
	size?: string;
	/** Identifier shared by product variants. */
	groupcode?: string;
	description?: string;
	/** Global Trade Item Number. */
	gtin?: string;
	/** Stock keeping unit. */
	sku?: string;
	brand?: string;
	/** Whether a unique product identifier exists, expressed as a string. */
	identifier_exists?: string;
	locale?: string;
	/** Product title used for Google feeds. */
	google_title?: string;
	gender?: string;
	/** Omnibus price, expressed as a string in the Web SDK guide. */
	omnibus_price?: string;
	/** Account-specific event parameters. */
	custom?: Record<string, unknown>;
}

/** Product data required for Insider cart and purchase items. */
export interface InsiderCartItem extends InsiderProduct {
	/** Number of units. */
	quantity: number;
}

/**
 * Insider's documented page definitions, including their required payloads.
 *
 * `home` and `other` need no payload. The SDK uses `category` for listing
 * pages, `cart` for baskets, and `purchase` for order confirmation pages.
 * A purchase requires an application-owned, durable per-order guard. The
 * helper does not deduplicate order IDs across reloads or reinitialization.
 *
 * @see https://academy.insiderone.com/docs/insider-web-sdk-integration-guide
 */
export type InsiderPageType =
	| {
			type: 'home';
			value?: { custom?: Record<string, unknown> };
	  }
	| {
			type: 'other';
			value?: { name?: string; custom?: Record<string, unknown> };
	  }
	| {
			type: 'category';
			value: { breadcrumb: string[] };
	  }
	| {
			type: 'product';
			value: InsiderProduct;
	  }
	| {
			type: 'cart';
			value: {
				total: number;
				items: InsiderCartItem[];
				shipping_cost?: number;
			};
	  }
	| {
			type: 'purchase';
			value: {
				order_id: string;
				total: number;
				items: InsiderCartItem[];
				shipping_cost?: number;
			};
	  };

declare global {
	interface Window {
		InsiderQueue?: { push: (...entries: unknown[]) => unknown };
	}
}

/** Insider tag and consent updates through its documented Web SDK queue. */
export const insiderManifest = {
	...vendorManifestContract,
	bootstrap: [{ name: 'InsiderQueue', type: 'setGlobal', value: [] }],
	category: '{{category}}',
	install: [
		{
			args: [{ type: 'user', value: '{{user}}' }],
			global: 'InsiderQueue',
			literalArgs: true,
			method: 'push',
			type: 'callGlobal',
		},
		{
			args: ['{{pageType}}'],
			global: 'InsiderQueue',
			literalArgs: true,
			method: 'push',
			type: 'callGlobal',
		},
		{
			args: [{ type: 'init' }],
			global: 'InsiderQueue',
			method: 'push',
			type: 'callGlobal',
		},
		{
			async: true,
			src: 'https://{{partnerName}}.api.useinsider.com/ins.js?id={{partnerId}}',
			type: 'loadScript',
		},
	],
	onConsentDenied: [
		{
			args: [{ type: 'user', value: { gdpr_optin: false } }],
			global: 'InsiderQueue',
			method: 'push',
			type: 'callGlobal',
		},
		{
			args: [{ type: 'other' }],
			global: 'InsiderQueue',
			method: 'push',
			type: 'callGlobal',
		},
		{
			args: [{ type: 'init' }],
			global: 'InsiderQueue',
			method: 'push',
			type: 'callGlobal',
		},
	],
	vendor: 'insider',
	vendorDetails: {
		homepageUrl: 'https://insiderone.com/',
		legalName: 'Insider PTE LTD',
		name: 'Insider One',
		privacyPolicyUrl: 'https://insiderone.com/privacy-policy/',
	},
} as const satisfies VendorManifest;

const insiderCurrencyManifest = {
	...insiderManifest,
	install: [
		insiderManifest.install[0],
		{
			args: [{ type: 'currency', value: '{{currency}}' }],
			global: 'InsiderQueue',
			method: 'push',
			type: 'callGlobal',
		},
		...insiderManifest.install.slice(1),
	],
} as const satisfies VendorManifest;

/** Account, current user, page context, and consent for the Insider tag. */
export interface InsiderTagOptions {
	/** Public partner name supplied by Insider. Trimmed and lowercased. */
	partnerName: string;
	/** Public partner ID supplied by Insider. Surrounding spaces are trimmed. */
	partnerId: string;
	/**
	 * Complete current user attributes for the final grant `user` push.
	 * Pass current checkout identifiers, such as `email` and `phone_number`,
	 * and account-specific attributes under `custom`. No historical queue
	 * identity is reused. Attributes are snapshotted when this helper is called.
	 * The helper overrides `gdpr_optin` with actual consent
	 * and sends no supplied attributes on denial. Values must be JSON-serializable
	 * and follow your Insider account's attribute and identifier definitions.
	 */
	user?: Record<string, unknown>;
	/**
	 * Current currency, for example `GBP`, pushed before page context and init.
	 * Required for multi-currency storefronts. If omitted, the helper sends no
	 * currency push and does not reset Insider's preserved or default currency.
	 */
	currency?: string;
	/**
	 * Complete page definition pushed after `user` and optional currency,
	 * before `init`. Values must be JSON-serializable. Custom data is passed
	 * as literal JSON without interpreting Inth runtime-value markers.
	 * Only use `purchase` after a durable per-order guard permits the attempt.
	 * Use `other` on confirmation-page revisits and keep reload on revocation.
	 * @default { type: 'other' }
	 */
	pageType?: InsiderPageType;
	/**
	 * Consent condition required before any Insider globals or requests.
	 * @default 'marketing'
	 */
	category?: HasCondition<AllConsentNames>;
}

/**
 * One DNS label, lowercase. A string so the remote option can declare it;
 * fixed-script-host proves from it that the partner name stays one label
 * under useinsider.com.
 */
const PARTNER_NAME_PATTERN = '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$';
const PARTNER_NAME_REGEXP = new RegExp(PARTNER_NAME_PATTERN, 'u');

/**
 * Builds the serializable manifest behind {@link insiderTag}. The partner
 * name must already be one lowercase DNS label, the partner ID trimmed, and
 * `user` JSON-serializable. Compiled fresh on every call, so one visitor's
 * attributes never come back from a shared cache.
 */
export const resolveInsiderManifest = function resolveInsiderManifest({
	partnerName,
	partnerId,
	category = 'marketing',
	currency,
	pageType = { type: 'other' },
	user = {},
}: InsiderTagOptions): ResolvedManifest {
	return compileManifest(
		currency === undefined ? insiderManifest : insiderCurrencyManifest,
		{
			category,
			currency,
			pageType,
			partnerId: encodeURIComponent(partnerId),
			partnerName,
			user: { ...user, gdpr_optin: true },
		}
	);
};

/**
 * What the Inth server may set for this vendor. The npm helper calls the same
 * resolver; current user attributes, currency, page context and a custom
 * consent condition stay npm-only. Marked pure so a bundler drops it from an
 * npm bundle that never reads it.
 */
export const remote =
	/* @__PURE__ */
	defineRemote(
		'insiderTag',
		{
			partnerId: {
				example: '10001234',
				kind: 'id',
				label: 'Partner ID',
				pattern: '^[0-9]+$',
				required: true,
			},
			partnerName: {
				example: 'acmestore',
				kind: 'id',
				label: 'Partner name',
				pattern: PARTNER_NAME_PATTERN,
				required: true,
			},
		},
		resolveInsiderManifest
	);

/**
 * Creates an Insider tag gated on marketing consent by default.
 *
 * The helper pushes current `user` attributes with `gdpr_optin: true`,
 * optional currency, page context, and `init` before inserting the loader.
 * Revocation pushes only `user.gdpr_optin: false`
 * followed by a neutral `other` page and `init` so the withdrawal init does
 * not reuse a purchase page. Keep reload-on-revocation enabled: Insider can
 * still show cookieless campaigns, and removing a loader does not unload its
 * SDK or cancel earlier queued entries.
 *
 * @remarks A missing or blank required ID, an invalid partner hostname, a
 *   blank or non-string currency, or user data that cannot be serialized to
 *   JSON logs an error with `console.error` and returns a script that never
 *   loads. Insider must enable Web SDK support
 *   for the account. Do not install it on pages containing payment card data.
 * @example
 * insiderTag({
 * 	partnerName: 'yourpartner',
 * 	partnerId: '123456',
 * 	pageType: { type: 'home' },
 * });
 * @see https://academy.insiderone.com/docs/integrate-insider-tag-into-your-website
 * @see https://academy.insiderone.com/docs/insider-web-sdk-integration-guide
 */
export const insiderTag = function insiderTag(
	options: InsiderTagOptions
): Script {
	const category = options?.category ?? 'marketing';
	const partnerName = readId(options?.partnerName)?.toLowerCase();
	if (partnerName === undefined || !PARTNER_NAME_REGEXP.test(partnerName)) {
		return skipMissingId('insiderTag', 'partnerName', {
			category,
			manifest: insiderManifest,
		});
	}
	const partnerId = readId(options?.partnerId);
	if (partnerId === undefined) {
		return skipMissingId('insiderTag', 'partnerId', {
			category,
			manifest: insiderManifest,
		});
	}

	const skipped = { category, manifest: insiderManifest };
	const { currency } = options;
	if (
		currency !== undefined &&
		(typeof currency !== 'string' || currency.trim().length === 0)
	) {
		return skipScript(
			'insiderTag: currency must be a non-blank string',
			skipped
		);
	}

	let user: Record<string, unknown>;
	try {
		user = JSON.parse(JSON.stringify(options.user ?? {})) as Record<
			string,
			unknown
		>;
	} catch {
		return skipScript('insiderTag: user must be JSON-serializable', skipped);
	}
	return resolvedManifestToScript(
		resolveInsiderManifest({
			category,
			currency,
			pageType: options.pageType,
			partnerId,
			partnerName,
			user,
		})
	);
};
