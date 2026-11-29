import type { Script } from '@inth/sdk/engine';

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

interface ZendeskWidgetApi {
	(...args: unknown[]): void;
	_?: IArguments[];
	s?: HTMLScriptElement;
	t?: number;
}

declare global {
	interface Window {
		zE?: ZendeskWidgetApi;
		zEmbed?: ZendeskWidgetApi;
	}
}

export const zendeskWidgetManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			// Zendesk's snippet looks up `#ze-snippet` to find its script element.
			attributes: { id: 'ze-snippet' },
			src: 'https://static.zdassets.com/ekr/snippet.js?key={{encodedKey}}',
			type: 'loadScript',
		},
	],
	onBeforeLoadGranted: [
		{
			aliases: ['zEmbed'],
			name: 'zE',
			properties: { t: runtimeTimestampValue },
			queue: { property: '_' },
			queueFormat: 'arguments',
			type: 'defineStubFunction',
		},
		{
			args: ['messenger:set', 'cookies', 'functional'],
			global: 'zE',
			type: 'callGlobal',
		},
	],
	onConsentDenied: [
		{
			args: ['messenger:set', 'cookies', 'none'],
			global: 'zE',
			type: 'callGlobal',
		},
	],
	onConsentGranted: [
		{
			args: ['messenger:set', 'cookies', 'functional'],
			global: 'zE',
			type: 'callGlobal',
		},
	],
	vendor: 'zendesk',
	vendorDetails: {
		homepageUrl: 'https://www.zendesk.com/',
		legalName: 'Zendesk, Inc.',
		name: 'Zendesk Messaging',
		privacyPolicyUrl:
			'https://www.zendesk.com/company/agreements-and-terms/privacy-notice/',
	},
} as const satisfies VendorManifest;

export interface ZendeskWidgetOptions {
	/** Public widget key from the Messaging widget's Installation panel. */
	key: string;
	/** Consent condition required to load the widget. @default 'functionality' */
	category?: Script['category'];
}

export const resolveZendeskWidgetManifest =
	function resolveZendeskWidgetManifest({
		category = 'functionality',
		key,
	}: ZendeskWidgetOptions): ResolvedManifest {
		return getCompiledManifest(zendeskWidgetManifest, {
			category,
			encodedKey: encodeURIComponent(key),
		});
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'zendeskWidget',
		{
			key: {
				example: '0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d',
				kind: 'id',
				label: 'Widget key',
				pattern: '^[A-Za-z0-9-]{1,64}$',
				required: true,
			},
		},
		resolveZendeskWidgetManifest
	);

/**
 * Loads Zendesk Messaging after consent with functional cookies enabled and
 * sets cookies to `none` on revocation.
 * Keep `reloadOnConsentRevoked` enabled to unload code already running.
 *
 * @example zendeskWidget({ key: 'YOUR_ZENDESK_WIDGET_KEY' });
 * @see https://developer.zendesk.com/api-reference/widget-messaging/web/core/#set-cookies
 */
export const zendeskWidget = function zendeskWidget(
	options: ZendeskWidgetOptions
): Script {
	const key = readId(options?.key);
	const category = options?.category ?? 'functionality';
	if (key === undefined) {
		return skipMissingId('zendeskWidget', 'key', {
			category,
			manifest: zendeskWidgetManifest,
		});
	}
	return resolvedManifestToScript(
		resolveZendeskWidgetManifest({ category, key })
	);
};
