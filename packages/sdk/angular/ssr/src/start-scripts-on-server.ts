/**
 * Starts the scripts a server render allows before the app hydrates, based
 * on the policies session's first-paint gates (`contractTwoStartPlan`).
 */
import type {
	InthProviderOptions,
	ɵSessionFirstPaintBoot as SessionFirstPaintBoot,
} from '@inth/angular';
import { ɵbootToFirstPaintPayload as bootToFirstPaintPayload } from '@inth/angular';
import { SAFE_NONCE } from '@inth/sdk/server';

/**
 * Adds the start of the scripts `boot`'s first-paint gates allow to the end
 * of `<body>`. Does nothing for a shared render (`boot.now === undefined`),
 * while the first layer asks for a choice or notice, or when no gate is open.
 *
 * @internal
 */
export const startScriptsOnServer = async function startScriptsOnServer(
	document: Document,
	options: InthProviderOptions,
	boot: SessionFirstPaintBoot,
	nonce: string | null | undefined
): Promise<void> {
	if (boot.now === undefined || boot.firstLayer !== 'none') {
		return;
	}
	let code: string | undefined;
	try {
		const loaded = await import('@inth/sdk/runtime/script-server-start');
		code = loaded.serverScriptStart({
			...(options as Parameters<typeof loaded.serverScriptStart>[0]),
			prefetch: {
				initialFirstPaint: bootToFirstPaintPayload(boot),
				initialPolicyPending: false,
				initialScriptRegistry: boot.init.scriptRegistry as NonNullable<
					Parameters<typeof loaded.serverScriptStart>[0]['prefetch']
				>['initialScriptRegistry'],
				now: boot.now,
			},
		});
	} catch {
		return;
	}
	if (!code || !document.body) {
		return;
	}
	const script = document.createElement('script');
	if (nonce && SAFE_NONCE.test(nonce)) {
		script.setAttribute('nonce', nonce);
	}
	script.textContent = code;
	document.body.appendChild(script);
};
