/**
 * The page's contract-2 surfaces: the shared surface controller
 * (`@inth/sdk/ui/utils/envelope-controller`) turned into the Astro banner's
 * DOM, the required links, and the `<ConsentDialogLink>` triggers bound to
 * `links:settings`. Every decision is the controller's; this file is its
 * DOM host. It renders the controller's state, binds controls, hands each
 * notice carrier to `observe`, and routes clicks with the view they were
 * rendered in.
 *
 * @internal
 */

import { createDomAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceState,
	SurfaceView,
} from '@inth/sdk/ui/utils/envelope-controller';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceControl,
} from '@inth/sdk/ui/utils/envelope-surface';

import {
	SESSION_BANNER_ATTRIBUTE,
	SESSION_CSS_ATTRIBUTE,
	SESSION_PROMPT_SLOT_ATTRIBUTE,
} from '../banner/slot';
import type { AstroConsentSaveInput } from '../client-types';
import type { PromptSlotData, RenderPromptOptions } from './render-prompt';
import { buildSessionPrompt, readSlot } from './render-prompt';

const CONTROL = 'data-inth-control';
const CARRIER = 'data-inth-carrier';
const TRIGGER_SELECTOR = '[data-inth-surface="trigger"]';

export interface SessionSurfaces {
	readonly controller: SurfaceController;
	readonly host: SurfaceHost;
	/** What the deprecated `acceptAll`, `rejectAll` and `save` do on contract 2 (§4.5). */
	readonly legacy: {
		press: (kind: 'accept-all' | 'reject-all') => Promise<void>;
		save: (consents: AstroConsentSaveInput) => void;
	};
	/** Render again when the open dialog changed. */
	sync: () => void;
	/** Render again on a page the router swapped in. */
	refresh: () => void;
	dispose: () => void;
}

export interface SessionSurfacesOptions extends RenderPromptOptions {
	host: SurfaceHost;
	/** Whether the preference dialog is open; the banner steps aside. */
	dialogOpen: () => boolean;
	branding: () => Parameters<typeof buildSessionPrompt>[2]['branding'];
	nonce?: string;
}

/** Without a `<ConsentBanner envelope>` spot, the required links still render. */
const NO_SLOT: PromptSlotData = {
	classNames: { actions: {}, banner: {}, branding: {}, button: {} },
	props: {},
};

/** Which part a click landed in: the banner or the required links. */
type Origin = 'banner' | 'links';

/** An action on the page's surfaces, with the view it was rendered from. */
type SurfaceIntent =
	| { kind: 'click'; origin: Origin; target: Element; view: SurfaceView | null }
	| { kind: 'press'; control: string; view: SurfaceView | null }
	| {
			kind: 'save';
			draft: readonly (readonly [string, boolean])[];
			view: SurfaceView | null;
	  };

/** A right link's title: exercises the right; an alternative group opens settings, which list each right. */
const pressRightLink = function pressRightLink(
	controller: SurfaceController,
	host: SurfaceHost,
	control: SurfaceControl,
	source: 'banner' | 'widget',
	view: SurfaceView | null
): void {
	if (source === 'banner') {
		controller.pressRight(control.id, 'first', host, undefined, view);
	} else if ((control.rights?.length ?? 0) > 1) {
		host.openSettings();
	} else {
		void controller.press(control.id, { source }, view);
	}
};

/** A click, by the clicked control's kind in the view it was rendered from. */
const dispatchClick = function dispatchClick(
	controller: SurfaceController,
	host: SurfaceHost,
	{ origin, target: clicked, view }: Extract<SurfaceIntent, { kind: 'click' }>
): void {
	const target = clicked.closest(`[${CONTROL}]`);
	const id = target?.getAttribute(CONTROL);
	if (!(target && id)) {
		return;
	}
	const source = origin === 'links' ? 'widget' : 'banner';
	const action = target.getAttribute('data-action');
	if (action) {
		controller.act(action as SurfaceAction, 'first', host, view);
		return;
	}
	const control = view?.envelope.controls.find((c) => c.id === id);
	if (id === 'links:settings') {
		host.openSettings();
	} else if (control?.kind === 'right-link') {
		pressRightLink(controller, host, control, source, view);
	} else if (control?.kind === 'close') {
		controller.close(view);
	} else if (control?.kind === 'objection-switch') {
		void controller.press(
			id,
			{ source, value: target.getAttribute('aria-checked') !== 'true' },
			view
		);
	} else if (control?.kind === 'notice-at-collection-link') {
		void controller.press(id, { source }, view);
	}
};

/**
 * Every action on the page's surfaces goes through here: a click by the
 * clicked control's kind in the view it was rendered from, and the legacy
 * wrappers' presses and saves. Sources: the banner `banner`, the required
 * links `widget`, the wrappers `custom-ui`.
 */
const dispatch = function dispatch(
	controller: SurfaceController,
	host: SurfaceHost,
	intent: SurfaceIntent
): Promise<unknown> | undefined {
	const { view } = intent;
	if (intent.kind === 'press') {
		return controller.press(intent.control, { source: 'custom-ui' }, view);
	}
	if (intent.kind === 'save') {
		for (const [control, value] of intent.draft) {
			controller.toggle(control, value, view);
		}
		controller.act('save', 'settings', host, view);
		return undefined;
	}
	dispatchClick(controller, host, intent);
	return undefined;
};

/** Adds the contract-2 stylesheet once, unless the server rendered it. */
const ensureStyles = function ensureStyles(nonce: string | undefined): void {
	if (document.querySelector(`[${SESSION_CSS_ATTRIBUTE}]`)) {
		return;
	}
	const style = document.createElement('style');
	style.setAttribute(SESSION_CSS_ATTRIBUTE, '');
	if (nonce) {
		style.nonce = nonce;
	}
	style.textContent = SESSION_CSS;
	document.head.append(style);
};

/**
 * Renders the banner and the required links and binds the triggers from
 * `session`, and keeps them in step with the controller.
 *
 * @param session - The page's contract-2 session.
 */
// oxlint-disable-next-line max-lines-per-function -- One closure over the controller and what it rendered.
export const attachSessionSurfaces = function attachSessionSurfaces(
	session: ControllerSession,
	options: SessionSurfacesOptions
): SessionSurfaces {
	const controller = createSurfaceController(session, {
		adapter: createDomAdapter(),
	});
	const { host } = options;
	const cleanups: (() => void)[] = [];
	let rendered: {
		state: unknown;
		dialog: boolean;
		roots: Element[];
	} = { dialog: false, roots: [], state: null };

	const release = (): void => {
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
	};

	const bindAll = function bindAll(root: Element): void {
		for (const element of root.querySelectorAll(`[${CONTROL}]`)) {
			const id = element.getAttribute(CONTROL);
			if (id) {
				cleanups.push(controller.bind(id, element));
			}
		}
		for (const element of root.querySelectorAll(`[${CARRIER}]`)) {
			cleanups.push(
				controller.observe(element.getAttribute(CARRIER) as CarrierId, element)
			);
		}
	};

	const renderSurfaces = function renderSurfaces(state: SurfaceState): void {
		const slot = document.querySelector<HTMLElement>(
			`[${SESSION_PROMPT_SLOT_ATTRIBUTE}]`
		);
		for (const stale of document.querySelectorAll(
			`[${SESSION_BANNER_ATTRIBUTE}]`
		)) {
			stale.remove();
		}
		const { banner, required } = buildSessionPrompt(
			state,
			slot ? readSlot(slot, SESSION_PROMPT_SLOT_ATTRIBUTE) : NO_SLOT,
			{ ...options, branding: options.branding() }
		);
		rendered.roots = [];
		if (banner && slot && !options.dialogOpen()) {
			banner.hidden = false;
			banner.setAttribute('data-inth-visible', 'true');
			banner.addEventListener('click', (event) =>
				dispatch(controller, host, {
					kind: 'click',
					origin: 'banner',
					target: event.target as Element,
					view: state.banner?.view ?? state.view,
				})
			);
			slot.after(banner);
			cleanups.push(controller.bind('surface', banner));
			bindAll(banner);
			rendered.roots.push(banner);
		}
		if (required) {
			required.addEventListener('click', (event) =>
				dispatch(controller, host, {
					kind: 'click',
					origin: 'links',
					target: event.target as Element,
					view: state.view,
				})
			);
			if (slot) {
				(rendered.roots[0] ?? slot).after(required);
			} else {
				document.body.append(required);
			}
			bindAll(required);
			rendered.roots.push(required);
		}
	};

	const syncTriggers = function syncTriggers(state: SurfaceState): void {
		const { settings } = state.persistent;
		for (const trigger of document.querySelectorAll<HTMLElement>(
			TRIGGER_SELECTOR
		)) {
			trigger.hidden = state.envelope === null;
			if (settings) {
				const label = state.text.labelOf(settings);
				trigger.setAttribute('aria-label', label?.text ?? '');
				if (label?.locked) {
					// A locked name is the pack's alone (§4.2).
					trigger.removeAttribute('aria-labelledby');
				}
				if (label && label.lang !== state.text.language) {
					trigger.setAttribute('lang', label.lang);
				}
				cleanups.push(
					controller.bind(settings.id, trigger),
					controller.observe('settingsLink', trigger)
				);
			}
		}
	};

	const sync = function sync(): void {
		const state = controller.getState();
		const dialog = options.dialogOpen();
		if (
			rendered.state === state &&
			rendered.dialog === dialog &&
			rendered.roots.every((root) => root.isConnected)
		) {
			return;
		}
		release();
		rendered = { dialog, roots: [], state };
		// Binding can make the session publish, which syncs again.
		renderSurfaces(state);
		syncTriggers(state);
	};

	ensureStyles(options.nonce);
	const unsubscribe = controller.subscribe(sync);
	sync();

	const legacy: SessionSurfaces['legacy'] = {
		async press(kind) {
			const { envelope, view } = controller.getState();
			const control = envelope?.controls.find((c) => c.kind === kind);
			if (control) {
				await dispatch(controller, host, {
					control: control.id,
					kind: 'press',
					view,
				});
			}
		},
		save(consents) {
			const { envelope, view } = controller.getState();
			const controls = envelope?.controls ?? [];
			const { vendors, ...purposes } = consents;
			const draft: [string, boolean][] = [];
			for (const [purpose, value] of Object.entries(purposes)) {
				const id = `purpose:${purpose}`;
				if (typeof value === 'boolean' && controls.some((c) => c.id === id)) {
					draft.push([id, value]);
				}
			}
			for (const [vendor, value] of Object.entries(vendors ?? {})) {
				for (const control of controls) {
					if (
						control.kind === 'operation-switch' &&
						control.vendor === vendor
					) {
						draft.push([control.id, value]);
					}
				}
			}
			dispatch(controller, host, { draft, kind: 'save', view });
		},
	};

	return {
		controller,
		dispose() {
			unsubscribe();
			release();
			for (const root of rendered.roots) {
				root.remove();
			}
			controller.dispose();
		},
		host,
		legacy,
		refresh() {
			rendered.state = null;
			sync();
		},
		sync,
	};
};
