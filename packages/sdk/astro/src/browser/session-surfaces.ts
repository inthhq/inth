/**
 * The page's contract-2 surfaces: the shared surface controller
 * (`@inth/sdk/ui/utils/envelope-controller`) turned into the Astro banner's
 * DOM, the required links, and the `<ConsentDialogLink>` triggers bound to
 * `links:settings`. Every decision is the controller's; this file is its
 * DOM host. It renders the controller's state, binds controls, hands each
 * notice carrier to `observe`, and routes clicks through the bound action
 * sets of the state they were rendered from.
 *
 * @internal
 */

import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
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

/** A link or switch, by its control's kind in the view it was rendered from. */
const pressControl = function pressControl(
	actions: SurfaceBoundActions,
	host: SurfaceHost,
	state: SurfaceState,
	target: Element,
	id: string
): void {
	const shown = state.banner?.view.envelope ?? state.envelope;
	const kind = shown?.controls.find((c) => c.id === id)?.kind;
	if (kind === 'right-link') {
		actions.pressRight(id, host);
	} else if (kind === 'close') {
		actions.close();
	} else if (kind === 'objection-switch') {
		void actions.press(id, {
			value: target.getAttribute('aria-checked') !== 'true',
		});
	} else if (kind === 'notice-at-collection-link') {
		void actions.press(id);
	}
};

/**
 * A click by the clicked control's kind, through the action set of the
 * state it was rendered from: the banner's (`banner`) or the required
 * links' (`widget`).
 */
const dispatchClick = function dispatchClick(
	host: SurfaceHost,
	state: SurfaceState,
	origin: Origin,
	clicked: Element
): void {
	const target = clicked.closest(`[${CONTROL}]`);
	const id = target?.getAttribute(CONTROL);
	if (!(target && id)) {
		return;
	}
	const actions: SurfaceBoundActions =
		origin === 'banner'
			? (state.banner?.actions ?? state.actions)
			: state.persistent.actions;
	const action = target.getAttribute('data-action');
	if (action && origin === 'banner') {
		actions.act(action as SurfaceAction, host);
	} else if (id === 'links:settings') {
		host.openSettings();
	} else {
		pressControl(actions, host, state, target, id);
	}
};

/** The set a legacy wrapper presses through: the banner's while it offers the control, else settings', as `custom-ui`. */
const legacyActions = function legacyActions(
	state: SurfaceState,
	control?: SurfaceControl
): SurfaceBoundActions {
	return (
		control?.layer === 'first' && state.banner
			? state.banner.actions
			: state.actions
	).as('custom-ui');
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
	const controller = createSurfaceController(session);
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
				dispatchClick(host, state, 'banner', event.target as Element)
			);
			slot.after(banner);
			cleanups.push(controller.bind('surface', banner));
			bindAll(banner);
			rendered.roots.push(banner);
		}
		if (required) {
			required.addEventListener('click', (event) =>
				dispatchClick(host, state, 'links', event.target as Element)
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
	// A tap on the server-rendered banner before this ran replays on the envelope it was made on.
	const stopTaps = replayEarlyTaps(controller, host);

	const legacy: SessionSurfaces['legacy'] = {
		async press(kind) {
			const state = controller.getState();
			const control = state.envelope?.controls.find((c) => c.kind === kind);
			if (control) {
				await legacyActions(state, control).press(control.id);
			}
		},
		save(consents) {
			const state = controller.getState();
			const controls = state.envelope?.controls ?? [];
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
			const actions = legacyActions(state);
			for (const [control, value] of draft) {
				actions.toggle(control, value);
			}
			actions.act('save', host);
		},
	};

	return {
		controller,
		dispose() {
			stopTaps();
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
