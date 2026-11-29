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
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

export type FullStoryCall = [
	command: string,
	argument: unknown,
	source: unknown,
	resolve: ((value: unknown) => void) | undefined,
	reject: ((reason: unknown) => void) | undefined,
	version: number,
];

export interface FullStoryApi {
	(
		command: `${string}Async`,
		argument?: unknown,
		source?: unknown,
		version?: number
	): Promise<unknown>;
	(
		command: string,
		argument?: unknown,
		source?: unknown,
		version?: number
	): unknown;
	q?: FullStoryCall[];
	_api?: (...args: FullStoryCall) => unknown;
	_v?: string;
	_w?: { fetch?: typeof fetch; XMLHttpRequest: typeof XMLHttpRequest };
}

declare global {
	interface Window {
		FS?: FullStoryApi;
		_fs_debug?: boolean;
		_fs_org?: string;
		_fs_host?: string;
		_fs_script?: string;
		_fs_capture_on_startup?: boolean;
		_fs_namespace?: string;
	}
}

const fullStoryBootstrapSteps = [
	{ ifUndefined: false, name: '_fs_debug', type: 'setGlobal', value: false },
	{
		ifUndefined: false,
		name: '_fs_host',
		type: 'setGlobal',
		value: '{{host}}',
	},
	{
		ifUndefined: false,
		name: '_fs_script',
		type: 'setGlobal',
		value: '{{script}}',
	},
	{
		ifUndefined: false,
		name: '_fs_org',
		type: 'setGlobal',
		value: '{{orgId}}',
	},
	{
		ifUndefined: false,
		name: '_fs_namespace',
		type: 'setGlobal',
		value: 'FS',
	},
	{
		dispatchProperty: '_api',
		ifUndefined: true,
		name: 'FS',
		properties: { _v: '2.1.0' },
		queue: { property: 'q' },
		queueFormat: 'array',
		type: 'defineStubFunction',
	},
] as const satisfies VendorManifest['install'];

const fullStoryBaseManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	persistAfterConsentRevoked: true,
	vendor: 'fullstory',
	vendorDetails: {
		homepageUrl: 'https://www.fullstory.com/',
		legalName: 'FullStory, Inc.',
		name: 'FullStory',
		privacyPolicyUrl: 'https://www.fullstory.com/legal/privacy-policy/',
	},
} satisfies Omit<VendorManifest, 'install'>;

export const fullStoryManifest = {
	...fullStoryBaseManifest,
	install: [
		...fullStoryBootstrapSteps,
		{
			async: true,
			attributes: { crossorigin: 'anonymous', 'data-fs-namespace': 'FS' },
			src: 'https://edge.fullstory.com/s/fs.js?org={{encodedOrgId}}',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

const fullStoryEuManifest = {
	...fullStoryBaseManifest,
	install: [
		...fullStoryBootstrapSteps,
		{
			async: true,
			attributes: { crossorigin: 'anonymous', 'data-fs-namespace': 'FS' },
			src: 'https://edge.eu1.fullstory.com/s/fs.js?org={{encodedOrgId}}',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

export interface FullStoryOptions {
	/** Organization ID supplied by FullStory. */
	orgId: string;
	/** FullStory host override. */
	host?: string;
	/** Script host/path without a scheme. */
	script?: string;
	/** Consent condition required before loading. @default 'measurement' */
	category?: Script['category'];
	/** Exact loader URL override. */
	scriptUrl?: string;
}

const isEuOrg = (orgId: string): boolean => {
	const sections = orgId.split('-');
	return (
		sections.length >= 3 &&
		(sections[0]?.length ?? 0) <= 1 &&
		sections.at(-1) === 'eu1'
	);
};

export const resolveFullStoryManifest = function resolveFullStoryManifest({
	category = 'measurement',
	host,
	orgId,
	script,
}: Omit<FullStoryOptions, 'scriptUrl'>): ResolvedManifest {
	const eu = isEuOrg(orgId);
	const resolvedHost =
		trimToUndefined(host) ?? (eu ? 'eu1.fullstory.com' : 'fullstory.com');
	const resolvedScript =
		trimToUndefined(script) ??
		(eu ? 'edge.eu1.fullstory.com/s/fs.js' : 'edge.fullstory.com/s/fs.js');
	return getCompiledManifest(eu ? fullStoryEuManifest : fullStoryManifest, {
		category,
		encodedOrgId: encodeURIComponent(orgId),
		host: resolvedHost,
		orgId,
		script: resolvedScript,
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'fullStory',
		{
			orgId: {
				example: 'o-1A2B3C-na1',
				kind: 'id',
				label: 'Organization ID',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolveFullStoryManifest
	);

/**
 * Loads FullStory only after measurement consent.
 * Keep reloadOnConsentRevoked enabled to stop recording on revocation.
 *
 * @example fullStory({ orgId: 'YOUR_ORG_ID' });
 * @see https://developer.fullstory.com/browser/getting-started/
 */
export const fullStory = function fullStory(options: FullStoryOptions): Script {
	const category = options?.category ?? 'measurement';
	const orgId = readId(options?.orgId);
	if (!orgId) {
		return skipMissingId('fullStory', 'orgId', {
			category,
			manifest: fullStoryManifest,
		});
	}
	const manifest = resolveFullStoryManifest({
		category,
		host: options.host,
		orgId,
		script: options.script,
	});
	const customScript = trimToUndefined(options.script);
	const customUrl =
		trimToUndefined(options.scriptUrl) ??
		(customScript ? `https://${customScript}` : undefined);
	return withScriptUrl(resolvedManifestToScript(manifest), customUrl);
};
