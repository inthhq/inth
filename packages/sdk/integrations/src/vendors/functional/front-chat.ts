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

declare global {
	interface Window {
		FrontChat?: (command: string, options?: Record<string, unknown>) => unknown;
	}
}

export const frontChatManifest = {
	...vendorManifestContract,
	category: 'functionality',
	install: [
		{
			async: true,
			src: 'https://chat-assets.frontapp.com/v1/chat.bundle.js',
			type: 'loadScript',
		},
	],
	onLoadGranted: [
		{
			args: ['init', '{{initOptions}}'],
			global: 'FrontChat',
			type: 'callGlobal',
		},
	],
	target: 'body',
	vendor: 'front-chat',
	vendorDetails: {
		homepageUrl: 'https://front.com/',
		legalName: 'FrontApp, Inc.',
		name: 'Front Chat',
		privacyPolicyUrl:
			'https://front.com/legal/front-products-and-services-privacy-notice',
	},
} as const satisfies VendorManifest;

export interface FrontChatOptions {
	/** Public chat ID from the Front channel's installation snippet. */
	chatId: string;
	/** Show Front's default launcher. @default true */
	useDefaultLauncher?: boolean;
	/** Custom or proxied Front Chat bundle URL. */
	scriptSrc?: string;
	/** CSP nonce forwarded to the loader and Front's generated scripts. */
	nonce?: string;
}

export const resolveFrontChatManifest = function resolveFrontChatManifest({
	chatId,
	nonce,
	useDefaultLauncher = true,
}: Omit<FrontChatOptions, 'scriptSrc'>): ResolvedManifest {
	const initOptions: Record<string, unknown> = {
		chatId,
		useDefaultLauncher,
	};
	const trimmedNonce = trimToUndefined(nonce);
	if (trimmedNonce) {
		initOptions.nonce = trimmedNonce;
	}
	return getCompiledManifest(frontChatManifest, { initOptions });
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'frontChat',
		{
			chatId: {
				example: '0123456789abcdef0123456789abcdef',
				kind: 'id',
				label: 'Chat ID',
				pattern: '^[A-Za-z0-9_-]+$',
				required: true,
			},
			useDefaultLauncher: {
				default: true,
				kind: 'boolean',
				label: "Show Front's default launcher",
			},
		},
		resolveFrontChatManifest
	);

/**
 * Creates a Front Chat script gated on functionality consent.
 *
 * Keep Inth's default reload-on-revocation behaviour enabled to stop an
 * already-running widget. Removing its loader cannot unload the SDK.
 *
 * @example frontChat({ chatId: 'YOUR_FRONT_CHAT_ID' });
 * @see https://help.front.com/en/articles/2049
 */
export const frontChat = function frontChat(options: FrontChatOptions): Script {
	const chatId = readId(options?.chatId);
	if (chatId === undefined) {
		return skipMissingId('frontChat', 'chatId', {
			category: 'functionality',
			manifest: frontChatManifest,
		});
	}

	const nonce = trimToUndefined(options.nonce);
	const script = withScriptUrl(
		resolvedManifestToScript(
			resolveFrontChatManifest({
				chatId,
				nonce,
				useDefaultLauncher: options.useDefaultLauncher,
			})
		),
		options.scriptSrc
	);
	return nonce ? { ...script, nonce } : script;
};

/**
 * Requests widget removal and session cleanup through Front's SDK.
 *
 * @example shutdownFrontChat();
 * @see https://dev.frontapp.com/docs/chat-sdk-reference
 */
export const shutdownFrontChat = function shutdownFrontChat(): void {
	if (typeof window !== 'undefined' && typeof window.FrontChat === 'function') {
		window.FrontChat('shutdown', { clearSession: true });
	}
};
