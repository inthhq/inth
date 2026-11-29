import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { listDataAttribute } from '../_shared/data-attribute.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		pirsch?: (
			eventName: string,
			options?: {
				duration?: number;
				meta?: Record<string, unknown>;
				non_interactive?: boolean;
			}
		) => Promise<null | undefined>;
		pirschClearSession?: () => void;
		pirschInit?: () => void;
		pirschNotFound?: () => void;
	}
}

export const pirschManifest = {
	...vendorManifestContract,
	afterLoad: [{ global: 'pirschInit', type: 'callGlobal' }],
	category: 'measurement',
	install: [
		{
			attributes: {
				'data-code': '{{identificationCode}}',
				'data-dev': '{{dev}}',
				'data-disable-page-views': '{{disablePageViews}}',
				'data-domain': '{{domain}}',
				'data-event-endpoint': '{{eventEndpoint}}',
				'data-hit-endpoint': '{{hitEndpoint}}',
				id: '{{scriptElementId}}',
			},
			defer: true,
			src: 'https://api.pirsch.io/{{scriptFile}}',
			type: 'loadScript',
		},
	],
	vendor: 'pirsch',
	vendorDetails: {
		homepageUrl: 'https://pirsch.io/',
		legalName: 'Emvi Software GmbH',
		name: 'Pirsch Analytics',
		privacyPolicyUrl: 'https://pirsch.io/privacy',
	},
} as const satisfies VendorManifest;

export interface PirschOptions {
	/** Your Pirsch identification code. */
	identificationCode: string;
	/** Additional dashboard domains, optionally including per-domain codes. */
	domain?: string | string[];
	/** Enable localhost testing by rewriting the tracked hostname. */
	dev?: string;
	/** Custom pageview endpoint. */
	hitEndpoint?: string;
	/** Custom event endpoint. */
	eventEndpoint?: string;
	/** Disable automatic pageview tracking. */
	disablePageViews?: boolean;
	/** Load Pirsch's extended script variant. */
	extended?: boolean;
	/** Custom loader URL. */
	scriptUrl?: string;
}

const presenceDataAttribute = function presenceDataAttribute(
	value: boolean | undefined
): string | undefined {
	return value === true ? '' : undefined;
};

export const resolvePirschManifest = function resolvePirschManifest(
	options: Omit<PirschOptions, 'scriptUrl'>
): ResolvedManifest {
	const extended = options.extended === true;
	return getCompiledManifest(pirschManifest, {
		dev: trimToUndefined(options.dev),
		disablePageViews: presenceDataAttribute(options.disablePageViews),
		domain: listDataAttribute(options.domain),
		eventEndpoint: trimToUndefined(options.eventEndpoint),
		hitEndpoint: trimToUndefined(options.hitEndpoint),
		identificationCode: options.identificationCode,
		scriptElementId: extended ? 'pirschextendedjs' : 'pianjs',
		scriptFile: extended ? 'pirsch-extended.js' : 'pa.js',
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'pirsch',
		{
			disablePageViews: {
				default: false,
				kind: 'boolean',
				label: 'Disable automatic page views',
			},
			domain: {
				example: 'rollup.example.com',
				kind: 'idList',
				label: 'Additional dashboard domains',
				maxItems: 20,
				pattern:
					'^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$',
				required: false,
			},
			extended: {
				default: false,
				kind: 'boolean',
				label: 'Load the extended script',
			},
			identificationCode: {
				example: 'abcdefghijklmnopqrstuvwxyz012345',
				kind: 'id',
				label: 'Identification code',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolvePirschManifest
	);

/**
 * Creates a Pirsch Analytics script gated on measurement consent.
 *
 * @example pirsch({ identificationCode: 'YOUR_IDENTIFICATION_CODE' });
 * @see https://docs.pirsch.io/get-started/frontend-integration
 */
export const pirsch = function pirsch(options: PirschOptions): Script {
	const identificationCode = readId(options.identificationCode);
	if (identificationCode === undefined) {
		return skipMissingId('pirsch', 'identificationCode', {
			category: 'measurement',
			manifest: pirschManifest,
		});
	}

	return withScriptUrl(
		resolvedManifestToScript(
			resolvePirschManifest({ ...options, identificationCode })
		),
		options.scriptUrl
	);
};
