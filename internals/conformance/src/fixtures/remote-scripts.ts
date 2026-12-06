/**
 * A backend that lists one remote script, for the tests that prove a
 * framework package passes `remoteScripts` on to the runtime.
 */
import type { V2Transport } from '@inth/sdk-core/session';

import { createMockV2Transport } from './v2-envelopes';

/** The file the remote script's manifest loads. */
export const REMOTE_PIXEL_SRC = 'https://cdn.remote-pixel.example/pixel.js';

/** The `scriptRegistry.load` list the Inth server sends: one marketing pixel. */
export const remotePixelLoad = () => [
	{
		id: 'remote-pixel',
		integration: 'remotePixel',
		manifest: {
			afterLoadSteps: [],
			bootstrapSteps: [
				{
					ifUndefined: true,
					name: 'remotePixelCalls',
					type: 'setGlobal',
					value: [],
				},
			],
			category: 'marketing',
			kind: 'inth.vendor-manifest',
			loadScript: { async: true, src: REMOTE_PIXEL_SRC, type: 'loadScript' },
			onBeforeLoadDeniedSteps: [],
			onBeforeLoadGrantedSteps: [],
			onConsentChangeSteps: [],
			onConsentDeniedSteps: [],
			onConsentGrantedSteps: [],
			onLoadDeniedSteps: [],
			onLoadGrantedSteps: [],
			schemaVersion: 1,
			setupSteps: [
				{
					queue: 'remotePixelCalls',
					type: 'pushToQueue',
					value: ['init', 'PX-1'],
				},
			],
			vendor: 'remote-pixel',
			vendorDetails: {
				name: 'Remote Pixel',
				privacyPolicyUrl: 'https://remote-pixel.example/privacy',
			},
		},
	},
];

/**
 * An opt-in (`DE`) transport whose `/init` lists {@link remotePixelLoad}.
 * The site's code declares no script, so a tag for
 * {@link REMOTE_PIXEL_SRC} can only come from `remoteScripts`.
 */
export const createRemoteScriptsTransport =
	function createRemoteScriptsTransport(): V2Transport {
		const base = createMockV2Transport('DE', Date.now);
		return {
			...base,
			init: async (query) => ({
				...(await base.init(query)),
				scriptRegistry: { load: remotePixelLoad() },
			}),
		};
	};

/** The tag `remoteScripts` inserts for the remote pixel, if any. */
export const remotePixelTag = (): HTMLScriptElement | null =>
	document.head.querySelector<HTMLScriptElement>(
		`script[src="${REMOTE_PIXEL_SRC}"]`
	);

/** Removes what the remote pixel's manifest left on `window`. */
export const clearRemotePixel = (): void => {
	Reflect.deleteProperty(window, 'remotePixelCalls');
};
