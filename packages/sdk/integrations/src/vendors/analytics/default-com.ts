import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import type { IntegrationConsentCondition } from '../../registry';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

export type DefaultComAutoDisplayScheduler =
	| boolean
	| {
			loader?: boolean;
			target: string | HTMLElement;
	  };

export interface DefaultComPixelOptions {
	autoDisplayScheduler?: DefaultComAutoDisplayScheduler;
	/** Consent required to load the Pixel. @default 'measurement' */
	category?: IntegrationConsentCondition;
	/** Public key from your Default workspace. */
	publicKey: string;
	/** Scheduler origins allowed by your Default workspace. */
	schedulerOrigins?: string[];
	/** Custom or proxied loader URL. @default 'https://handshake.default.com/index.js' */
	scriptUrl?: string;
}

export interface DefaultComFormsSdkOptions extends Omit<
	DefaultComPixelOptions,
	'category'
> {
	/** Consent required to load the standalone Forms SDK. @default 'functionality' */
	category?: IntegrationConsentCondition;
	/** Default API endpoint override. */
	endpoint?: string;
	/** Custom or proxied loader URL. @default 'https://handshake.default.com/sdk.js' */
	scriptUrl?: string;
}

interface DefaultComConsent {
	analytics: boolean;
	marketing: boolean;
}

interface DefaultComPixelBootstrap {
	autoDisplayScheduler?: DefaultComAutoDisplayScheduler;
	key?: string;
	q?: unknown[];
	schedulerOrigins?: string[];
	setConsent?: (consent: Partial<DefaultComConsent>) => void;
}

export interface DefaultComFormsSdkInitOptions {
	autoDisplayScheduler?: DefaultComAutoDisplayScheduler;
	endpoint?: string;
	publicKey: string;
	schedulerOrigins?: string[];
}

export type DefaultComFormResponses = Record<
	string,
	string | number | boolean | string[] | null
>;

export type DefaultComSubmitFormOptions = {
	autoDisplayScheduler?: DefaultComAutoDisplayScheduler;
	metadata?: Record<string, unknown>;
	responses: DefaultComFormResponses;
} & (
	| { formId: string; pixelFormId?: string }
	| { formId?: string; pixelFormId: string }
);

export type DefaultComSubmitFormResult =
	| {
			error: string;
			status: number;
			success: false;
	  }
	| {
			redirect?: { url: string };
			scheduler?: { url: string };
			status: number;
			success: true;
			workflow?: unknown;
	  };

export interface DefaultComFormInteractionOptions {
	eventType?: string;
	fieldName: string;
	fieldType?: string;
	fieldValue: string;
	formId?: string;
	formName?: string;
	responses?: Record<string, string>;
}

export interface DefaultComSchedulerEventMap {
	closed: undefined;
	displayed: { bookingParam: string; orgSlug: string };
	meeting_booked: {
		meetingId: string;
		personEmail: string;
		startTime: string;
	};
	meeting_cancelled: { meetingId: string };
	meeting_timeout: { meetingId?: string };
}

export type DefaultComSchedulerSubscription<
	EventType extends keyof DefaultComSchedulerEventMap,
> = (
	handler: (payload: DefaultComSchedulerEventMap[EventType]) => void
) => () => void;

export interface DefaultComScheduler {
	display: (url: string, option?: DefaultComAutoDisplayScheduler) => () => void;
	onClosed: DefaultComSchedulerSubscription<'closed'>;
	onDisplayed: DefaultComSchedulerSubscription<'displayed'>;
	onMeetingBooked: DefaultComSchedulerSubscription<'meeting_booked'>;
	onMeetingCancelled: DefaultComSchedulerSubscription<'meeting_cancelled'>;
	onMeetingTimeout: DefaultComSchedulerSubscription<'meeting_timeout'>;
}

export interface DefaultComFormsSdkClient {
	init: (options: DefaultComFormsSdkInitOptions) => void;
	on: <EventType extends keyof DefaultComSchedulerEventMap>(
		eventType: EventType,
		handler: (payload: DefaultComSchedulerEventMap[EventType]) => void
	) => () => void;
	recordFormInteraction: (
		options: DefaultComFormInteractionOptions
	) => Promise<void>;
	scheduler: DefaultComScheduler;
	setConsent: (consent: Partial<DefaultComConsent>) => void;
	submitForm: (
		options: DefaultComSubmitFormOptions
	) => Promise<DefaultComSubmitFormResult>;
}

declare global {
	interface Window {
		__defaultPixel__?: DefaultComPixelBootstrap;
		DefaultPixel?: Pick<
			DefaultComFormsSdkClient,
			'on' | 'scheduler' | 'submitForm'
		>;
		DefaultPixelSDK?: DefaultComFormsSdkClient;
	}
}

const vendorDetails = {
	homepageUrl: 'https://www.default.com/',
	legalName: 'Tomo HQ, Inc.',
	name: 'Default',
	privacyPolicyUrl: 'https://www.default.com/legal/privacy',
};

export const defaultComPixelManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			ifUndefined: false,
			name: '__defaultPixel__',
			type: 'setGlobal',
			value: '{{pixelConfig}}',
		},
		{
			async: true,
			src: 'https://handshake.default.com/index.js',
			type: 'loadScript',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'default-com',
	vendorDetails,
} as const satisfies VendorManifest;

export const defaultComFormsSdkManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			src: 'https://handshake.default.com/sdk.js',
			type: 'loadScript',
		},
	],
	onLoadGranted: [
		{
			args: ['{{initOptions}}'],
			global: 'DefaultPixelSDK',
			method: 'init',
			type: 'callGlobal',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'default-com',
	vendorDetails,
} as const satisfies VendorManifest;

export const resolveDefaultComPixelManifest =
	function resolveDefaultComPixelManifest({
		autoDisplayScheduler,
		category = 'measurement',
		publicKey,
		schedulerOrigins,
	}: Omit<DefaultComPixelOptions, 'scriptUrl'>): ResolvedManifest {
		const pixelConfig: Record<string, unknown> = { key: publicKey };
		if (autoDisplayScheduler !== undefined) {
			pixelConfig.autoDisplayScheduler = autoDisplayScheduler;
		}
		if (schedulerOrigins !== undefined) {
			pixelConfig.schedulerOrigins = schedulerOrigins;
		}
		return getCompiledManifest(defaultComPixelManifest, {
			category,
			pixelConfig,
		});
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'defaultComPixel',
		{
			publicKey: {
				example: '39af45d7-093f-4efe-a5d1-5bdb462fc4e0',
				kind: 'id',
				label: 'Public key',
				pattern: '^[A-Za-z0-9_-]{1,128}$',
				required: true,
			},
		},
		resolveDefaultComPixelManifest
	);

/**
 * Loads the Default Pixel only after measurement consent.
 *
 * @example defaultComPixel({ publicKey: 'YOUR_PUBLIC_KEY' });
 * @see https://docs.os.default.com/pixel-sdk-reference
 */
export const defaultComPixel = function defaultComPixel(
	options: DefaultComPixelOptions
): Script {
	const category = (options?.category ?? 'measurement') as NonNullable<
		Script['category']
	>;
	const publicKey = readId(options?.publicKey);
	if (!publicKey) {
		return skipMissingId('defaultComPixel', 'publicKey', {
			category,
			manifest: defaultComPixelManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveDefaultComPixelManifest({
				autoDisplayScheduler: options.autoDisplayScheduler,
				category: options.category,
				publicKey,
				schedulerOrigins: options.schedulerOrigins,
			})
		),
		options.scriptUrl
	);
};

/**
 * Loads the standalone Default Forms SDK only after functionality consent.
 *
 * @example defaultComFormsSdk({ publicKey: 'YOUR_PUBLIC_KEY' });
 * @see https://docs.os.default.com/pixel-sdk-reference
 */
export const defaultComFormsSdk = function defaultComFormsSdk(
	options: DefaultComFormsSdkOptions
): Script {
	const category = (options?.category ?? 'functionality') as NonNullable<
		Script['category']
	>;
	const publicKey = readId(options?.publicKey);
	if (!publicKey) {
		return {
			...skipMissingId('defaultComFormsSdk', 'publicKey', {
				category,
				manifest: defaultComFormsSdkManifest,
			}),
			id: 'default-com-forms-sdk',
		};
	}
	const initOptions: Record<string, unknown> = { publicKey };
	if (options.autoDisplayScheduler !== undefined) {
		initOptions.autoDisplayScheduler = options.autoDisplayScheduler;
	}
	const endpoint = trimToUndefined(options.endpoint);
	if (endpoint !== undefined) {
		initOptions.endpoint = endpoint;
	}
	if (options.schedulerOrigins !== undefined) {
		initOptions.schedulerOrigins = options.schedulerOrigins;
	}
	return {
		...withScriptUrl(
			resolvedManifestToScript(
				getCompiledManifest(defaultComFormsSdkManifest, {
					category,
					initOptions,
				})
			),
			options.scriptUrl
		),
		id: 'default-com-forms-sdk',
	};
};
