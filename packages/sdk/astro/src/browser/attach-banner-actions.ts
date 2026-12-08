/**
 * The delegated listener behind `<PrivacyChoicesLink />`, `<IABConsentBanner />`,
 * and any custom `data-inth-action` controls. Small, for the first-load chunk.
 *
 * @internal
 */

import { resolveAction } from './banner-actions.model';
import { getWindow } from './get-window';
import { readIABSurfaceHooks } from './iab-surface-hooks';
import { ACTIONS_KEY } from './page-state.model';
import { readPrivacyRightHooks } from './privacy-right-hooks';
import { readDeferredClientHooks } from './register-deferred-client';
import { warmDialog } from './warm-dialog';

const warmDialogOnIntent = function warmDialogOnIntent(event: Event): void {
	const resolved = resolveAction(event.target);
	const client = getWindow()?.__inthAstro;
	if (
		!client ||
		(resolved?.action !== 'customize' && resolved?.action !== 'opt-out')
	) {
		return;
	}
	void warmDialog(client);
};

/**
 * Whether the live session surface already pressed the right a
 * `<PrivacyChoicesLink />` names (`session-surfaces.ts`).
 */
const rightPressedLive = (event: Event, element: Element | null): boolean =>
	event.defaultPrevented &&
	element?.hasAttribute('data-inth-right-control') === true;

/**
 * Wire the delegated handler for `data-inth-action` controls.
 * Calling this more than once is a no-op.
 */
export const attachBannerActions = function attachBannerActions(): void {
	const browserWindow = getWindow();
	if (!browserWindow || browserWindow[ACTIONS_KEY]) {
		return;
	}
	browserWindow[ACTIONS_KEY] = true;

	document.addEventListener('pointerover', warmDialogOnIntent, {
		passive: true,
	});
	document.addEventListener('focusin', warmDialogOnIntent);

	document.addEventListener('click', (event) => {
		const resolved = resolveAction(event.target);
		if (!resolved) {
			return;
		}
		const client = browserWindow.__inthAstro;
		if (!client) {
			return;
		}
		if (rightPressedLive(event, resolved.element)) {
			return;
		}
		event.preventDefault();
		if (resolved.action === 'dismiss') {
			const hooks = readDeferredClientHooks(client);
			if (hooks) {
				void (async () => {
					const engine = await hooks.engine();
					await engine.runtime.kernel.commands.dismissNotice();
				})();
			} else {
				void client.runtime?.kernel.commands.dismissNotice();
			}
			return;
		}
		if (resolved.action === 'accept') {
			void client.acceptAll();
			return;
		}
		if (resolved.action === 'reject') {
			void client.rejectAll();
			return;
		}
		if (resolved.action === 'save') {
			const deferred = readDeferredClientHooks(client);
			void (async () => {
				const target = deferred ? await deferred.engine() : client;
				await readIABSurfaceHooks(target)?.save();
			})();
			return;
		}
		if (resolved.action === 'opt-out') {
			void client.optOut(resolved.element);
			return;
		}
		if (resolved.action === 'customize') {
			const insideIABBanner =
				resolved.dialog === 'iab' &&
				resolved.element?.closest('[data-testid="iab-consent-banner-root"]') !==
					null;
			if (insideIABBanner) {
				const modality =
					event.detail > 0 ||
					('pointerType' in event &&
						Boolean((event as PointerEvent).pointerType))
						? 'pointer'
						: 'keyboard';
				const deferred = readDeferredClientHooks(client);
				void (async () => {
					const target = deferred ? await deferred.engine() : client;
					const iabHooks = readIABSurfaceHooks(target);
					if (iabHooks) {
						await iabHooks.expand(resolved.tab ?? 'purposes', modality);
					} else {
						await target.openDialog('iab', resolved.tab);
					}
				})();
				return;
			}
			// A `<PrivacyChoicesLink />` the server named after a right, clicked
			// before the engine attached: press that right once it has, as the
			// link does afterwards, and open the dialog only if nothing was.
			const right = resolved.element?.getAttribute('data-inth-right-control');
			if (right) {
				const deferred = readDeferredClientHooks(client);
				void (async () => {
					const target = deferred ? await deferred.engine() : client;
					const pressed = await readPrivacyRightHooks(target)?.press(right);
					if (!pressed) {
						await target.openDialog(resolved.dialog, resolved.tab);
					}
				})();
				return;
			}
			void client.openDialog(resolved.dialog, resolved.tab);
			return;
		}
		client.closeDialog();
	});
};
