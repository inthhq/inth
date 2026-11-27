/**
 * Mounts the IAB UI alongside the ordinary session UI for a policies
 * session client:
 * - Where the resolved policy carries `iab-tcf` and the first layer is
 *   `choice`, the IAB UI owns the first layer and preference center.
 * - Where the policy carries no `iab-tcf` adapter (or the first layer is a
 *   notice), the ordinary session UI runs.
 */

import { onKernelSession } from '@inth/sdk-core/iab-support';
import type { ConsentSession } from '@inth/sdk-core/session';
import { generateThemeCSS } from '@inth/sdk-ui/theme';
import { prefersReducedMotion } from '@inth/sdk-ui/utils/reduced-motion';

import type {
	ConsentClient,
	ConsentUIHandle,
	ConsentUIOptions,
} from '../consent-client.model';
import { stylesheet as iabStylesheet } from '../generated/iab-styles';
import { stylesheet as baseStylesheet } from '../generated/styles';
import { createSlotApplier } from '../ui/create-slot-applier';
import { appendStylesheetLinks, createUIRoot } from '../ui/create-ui-root';
import type {
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from '../ui/session-ui';
import type { SurfaceContext } from '../ui/surface.model';
import { createIABSurface } from './create-iab-surface';
import { adapterStyles } from './iab-adapter-styles.model';
import { iabOwnsFirstLayer } from './iab-state-source';
import { loadSessionUI } from './load-session-ui';

const resolveContainer = (
	container: ConsentUIOptions['container']
): HTMLElement => {
	if (typeof container === 'string') {
		const found = document.querySelector<HTMLElement>(container);
		if (!found) {
			throw new Error(
				`@inth/sdk: UI container ${JSON.stringify(container)} not found.`
			);
		}
		return found;
	}
	return container ?? document.body;
};

const toSessionUIOptions = (
	client: ConsentClient,
	options: ConsentUIOptions
): SessionUIOptions => {
	const bannerOpt =
		typeof options.banner === 'object'
			? {
					blockUntilChoice: options.banner.blockUntilChoice,
					legalLinks: options.banner.legalLinks,
				}
			: options.banner;
	return {
		banner: bannerOpt,
		colorScheme: options.colorScheme,
		container: options.container,
		css: options.css,
		legalLinks: client.options.legalLinks,
		noStyle: options.noStyle,
		nonce: client.options.nonce,
		shadow: options.shadow,
		styles: options.styles,
		stylesheetUrls: options.stylesheetUrls,
		suppressBanner: () => iabOwnsFirstLayer(client.getSnapshot()),
		theme: options.theme,
	};
};

/** Mount IAB + ordinary session UI for a contract-2 policies client. */
export const mountSessionIABUI = function mountSessionIABUI(
	client: ConsentClient,
	options: ConsentUIOptions = {}
): ConsentUIHandle {
	const styleText = [
		options.styles !== false && !options.noStyle
			? `${baseStylesheet}\n${iabStylesheet}\n${adapterStyles}`
			: '',
		options.theme ? generateThemeCSS(options.theme) : '',
		options.css ?? '',
	]
		.filter(Boolean)
		.join('\n');

	const ui = createUIRoot(
		resolveContainer(options.container),
		options,
		styleText,
		client.options.nonce,
		(created) => {
			appendStylesheetLinks(created, options.stylesheetUrls, client.options.nonce);
		}
	);
	const slotApplier = createSlotApplier(options.theme?.slots);

	const ctx: SurfaceContext = {
		acceptFromBanner: () => client.acceptAll(),
		addSheets: () => undefined,
		client,
		disableAnimation: options.disableAnimation ?? prefersReducedMotion(),
		legalLinks: client.options.legalLinks,
		noStyle: options.noStyle ?? false,
		onOptOutLink: () => undefined,
		root: ui.themeRoot,
		slot: (element, key) => slotApplier(element, key),
	};

	const iabSurface = createIABSurface(ctx, options);
	let destroyed = false;
	let sessionUI: SessionUIHandle | null = null;

	const mountOrdinary = (session: ConsentSession): void => {
		void (async () => {
			try {
				const mountSessionUI = await loadSessionUI(client.options.nonce);
				if (destroyed || sessionUI) {
					return;
				}
				sessionUI = mountSessionUI(
					session as unknown as SurfaceSession,
					toSessionUIOptions(client, options)
				);
			} catch (error) {
				// oxlint-disable-next-line no-console -- Session UI load diagnostic.
				console.error('@inth/sdk: failed to load session UI.', error);
			}
		})();
	};

	const unsubKernelSession = onKernelSession(client.kernel, mountOrdinary);
	const update = (): void => {
		if (!destroyed) {
			iabSurface.sync(client.getSnapshot());
		}
	};
	const unsubClient = client.subscribe(update);
	update();

	return {
		destroy() {
			destroyed = true;
			unsubClient();
			unsubKernelSession();
			iabSurface.destroy();
			sessionUI?.destroy();
			sessionUI = null;
			ui.releaseScheme();
			ui.host.remove();
		},
		host: ui.host,
		root: ui.root,
		update,
	};
};
