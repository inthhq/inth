import type { PresentationAction } from '@inth/sdk-core';
import { CONTROL_ATTRIBUTE } from '@inth/sdk-ui/utils/envelope-binding';
import { createSurfaceController } from '@inth/sdk-ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk-ui/utils/envelope-controller';
import type { SurfaceControl } from '@inth/sdk-ui/utils/envelope-surface';

import { dropRejection } from '../drop-rejection';
import { classes } from '../generated/styles';
import { h } from './dom';
import type { SessionFooter, SessionSurfaces, SurfaceContext } from './surface';

/** The session members the stock surfaces use. */
export type SurfaceSession = ControllerSession;

const hostOf = (ctx: SurfaceContext): SurfaceHost => ({
	closeSettings: () => ctx.client.closeDialog(),
	openSettings: () => ctx.client.openDialog(),
});

const link = function link(
	ctx: SurfaceContext,
	control: SurfaceControl,
	label: string,
	onclick: () => void,
	href?: string
): HTMLElement {
	const attrs = {
		[CONTROL_ATTRIBUTE]: control.id,
		class: ctx.noStyle ? '' : classes.banner.rightLink,
		'data-icon': control.icon,
		'data-testid': `consent-control-${control.id}`,
		onclick,
	};
	return href === undefined
		? h('button', { ...attrs, type: 'button' }, label)
		: h('a', { ...attrs, href }, label);
};

const statusOf = (state: SurfaceState, id: string): HTMLElement =>
	h(
		'span',
		{ 'data-testid': `consent-control-status-${id}`, role: 'status' },
		state.exercisedText
	);

/**
 * Right links with their status, the notice at collection and the signal
 * line (§4.2). A right link's title only exercises it; settings list each
 * right of an alternative group and add a separate "allow again" action.
 */
// oxlint-disable-next-line max-lines-per-function -- One list of the envelope's link kinds.
const renderLinks = function renderLinks(
	controller: SurfaceController,
	state: SurfaceState,
	ctx: SurfaceContext,
	mode: 'first' | 'persistent' | 'settings'
): HTMLElement[] {
	const { links, text } = state;
	if (!links) {
		return [];
	}
	const layer = mode === 'settings' ? 'settings' : 'first';
	const source = layer === 'first' ? 'banner' : 'dialog';
	const host = hostOf(ctx);
	const out: HTMLElement[] = [];
	if (mode === 'settings') {
		for (const entry of state.rightEntries) {
			const { control, right } = entry;
			out.push(
				link(ctx, control, entry.label, () =>
					controller.pressRight(control.id, 'settings', host, right)
				)
			);
			if (entry.exercised) {
				out.push(
					statusOf(state, control.id),
					h(
						'button',
						{
							'data-testid': `consent-control-lift-${right}`,
							onclick: () => controller.lift(control.id, right),
							type: 'button',
						},
						state.liftText
					)
				);
			}
		}
	} else {
		const rights =
			mode === 'persistent'
				? state.persistent.rights
				: links.rights.filter(
						(c) => c.layer === 'first' || state.persistent.rights.includes(c)
					);
		for (const right of rights) {
			out.push(
				link(ctx, right, text.label(right), () =>
					controller.pressRight(right.id, 'first', host)
				)
			);
			if ((right.exercised?.length ?? 0) > 0) {
				out.push(statusOf(state, right.id));
			}
		}
	}
	const nac = links.noticeAtCollection;
	if (nac) {
		out.push(
			link(
				ctx,
				nac,
				text.label(nac),
				() => dropRejection(controller.press(nac.id, { source })),
				state.noticeHref
			)
		);
	}
	if (links.signalStatus) {
		out.push(
			h(
				'span',
				{
					[CONTROL_ATTRIBUTE]: links.signalStatus.id,
					'data-testid': 'consent-control-signal-status',
					role: 'status',
				},
				text.label(links.signalStatus)
			)
		);
	}
	return out.length > 0
		? [
				h(
					'div',
					{
						class: ctx.noStyle ? '' : classes.banner.rights,
						'data-testid': `consent-${source}-links`,
					},
					...out
				),
			]
		: [];
};

/** First-layer controls only the banner shows: objection switches and close. */
const firstLayerControls = function firstLayerControls(
	controller: SurfaceController,
	state: SurfaceState,
	ctx: SurfaceContext
): HTMLElement[] {
	const out = (state.links?.objections ?? [])
		.filter((c) => c.layer === 'first')
		.map((objection) => {
			const checked = objection.value === true;
			return h(
				'button',
				{
					[CONTROL_ATTRIBUTE]: objection.id,
					'aria-checked': String(checked),
					'aria-label': state.text.label(objection),
					class: ctx.noStyle ? '' : classes.switch.root,
					'data-size': ctx.noStyle ? undefined : 'small',
					'data-state': checked ? 'checked' : 'unchecked',
					onclick: () =>
						dropRejection(
							controller.press(objection.id, {
								source: 'banner',
								value: !checked,
							})
						),
					role: 'switch',
					type: 'button',
				},
				h(
					'span',
					{ class: ctx.noStyle ? '' : classes.switch.track },
					h('span', { class: ctx.noStyle ? '' : classes.switch.thumb })
				)
			);
		});
	const close = state.links?.close;
	if (close) {
		out.push(
			h(
				'button',
				{
					[CONTROL_ATTRIBUTE]: close.id,
					'aria-label': state.text.label(close, 'Close'),
					class: ctx.noStyle ? '' : classes.dialog.closeButton,
					'data-testid': 'consent-banner-close-button',
					onclick: () => controller.close(),
					type: 'button',
				},
				'×'
			)
		);
	}
	return out;
};

/** Two-step lift (§10.7): the opt-in confirmation, open for 15 minutes after step 1. */
const confirmation = function confirmation(
	controller: SurfaceController,
	state: SurfaceState
): HTMLElement[] {
	const { confirm, text } = state;
	if (confirm === null) {
		return [];
	}
	return [
		h(
			'div',
			{ 'data-testid': 'consent-widget-confirm-lift', role: 'alert' },
			text.slot('confirm.lift')?.text ??
				'Confirm that you want to allow this again. ',
			h(
				'button',
				{
					onclick: () =>
						dropRejection(
							controller.press(confirm, { lift: true, source: 'dialog' })
						),
					type: 'button',
				},
				text.slot('confirm.lift.yes')?.text ?? 'Confirm'
			),
			h(
				'button',
				{ onclick: () => controller.cancelConfirm(), type: 'button' },
				text.slot('close')?.text ?? 'Cancel'
			)
		),
	];
};

/** Binds every rendered control, footer buttons through `controls`, and observes delivery. */
const attachAll = function attachAll(
	controller: SurfaceController,
	root: HTMLElement,
	controls: Partial<Record<PresentationAction, string>>,
	targets: readonly string[]
): () => void {
	const cleanups = [controller.bind('surface', root)];
	for (const button of root.querySelectorAll<HTMLElement>('[data-action]')) {
		const id = controls[button.dataset.action as PresentationAction];
		if (id !== undefined && id !== 'save') {
			cleanups.push(controller.bind(id, button));
		}
	}
	for (const element of root.querySelectorAll(`[${CONTROL_ATTRIBUTE}]`)) {
		const id = element.getAttribute(CONTROL_ATTRIBUTE);
		if (id) {
			cleanups.push(controller.bind(id, element));
		}
	}
	cleanups.push(controller.observe(root, targets));
	return () => {
		for (const cleanup of cleanups) {
			cleanup();
		}
	};
};

const footer = function footer(
	controller: SurfaceController,
	state: SurfaceState,
	layer: 'first' | 'settings'
):
	| (Omit<SessionFooter, 'extras' | 'attach'> & {
			controls: Partial<Record<PresentationAction, string>>;
	  })
	| null {
	const actions = layer === 'first' ? state.first : state.settings;
	return (
		actions && {
			...actions,
			label: (action) => state.labels[action],
			onAction: (action, ctx) => controller.act(action, layer, hostOf(ctx)),
		}
	);
};

/**
 * Renders the stock banner, preference centre and trigger from a contract-2
 * session (impl/sdk.md §4.2): pass the result as `mountConsentUI`'s
 * `session`. The behaviour is the shared `createSurfaceController`; this
 * only turns its state into DOM.
 *
 * @example
 * ```ts
 * const session = createConsentSession({ contract: 2, backendURL });
 * await session.start();
 * mountConsentUI(client, { session: createSessionSurfaces(session) });
 * ```
 */
export const createSessionSurfaces = function createSessionSurfaces(
	session: SurfaceSession
): SessionSurfaces {
	const controller = createSurfaceController(session, {
		viewportWidth:
			typeof window === 'undefined' ? undefined : window.innerWidth,
	});
	let revision = 0;
	return {
		banner() {
			const state = controller.getState();
			const f = footer(controller, state, 'first');
			const { persistent } = state;
			const hasLinks =
				persistent.rights.length > 0 ||
				persistent.noticeAtCollection !== undefined ||
				persistent.signalStatus !== undefined;
			if (!state.layout || !(f || hasLinks)) {
				return null;
			}
			if (!f) {
				// Persistent links stay on every page once the first layer is answered (§4.2).
				return {
					actionGroups: [],
					attach: (root) =>
						attachAll(controller, root, {}, state.deliveries.persistent),
					description: undefined,
					extras: (ctx) => renderLinks(controller, state, ctx, 'persistent'),
					label: () => undefined,
					linksOnly: true,
					onAction: () => undefined,
					orderedActions: [],
					position: 'bottom',
					primaryActions: [],
					title: undefined,
					variant: 'bar',
				};
			}
			return {
				...f,
				attach: (root) =>
					attachAll(controller, root, f.controls, state.deliveries.firstLayer),
				description: state.description,
				extras: (ctx) => [
					...renderLinks(controller, state, ctx, 'first'),
					...firstLayerControls(controller, state, ctx),
				],
				linksOnly: false,
				position: state.layout.position,
				title: state.title,
				variant: state.layout.variant,
			};
		},
		key() {
			const { envelope, container } = controller.getState();
			return `${envelope?.hash ?? 'none'}|${container}|${revision}`;
		},
		preferences() {
			const state = controller.getState();
			const f = footer(controller, state, 'settings');
			if (!f) {
				return null;
			}
			return {
				...f,
				attach: (root) =>
					attachAll(controller, root, f.controls, state.deliveries.persistent),
				extras: (ctx) => [
					...renderLinks(controller, state, ctx, 'settings'),
					...confirmation(controller, state),
				],
				rows: state.rowViews,
				toggle: (id, value) => controller.toggle(id, value),
			};
		},
		subscribe(listener) {
			const unsubscribe = controller.subscribe(() => {
				revision += 1;
				listener();
			});
			const resize = () => controller.setViewportWidth(window.innerWidth);
			if (typeof window !== 'undefined') {
				window.addEventListener('resize', resize);
			}
			return () => {
				unsubscribe();
				if (typeof window !== 'undefined') {
					window.removeEventListener('resize', resize);
				}
			};
		},
		trigger() {
			const state = controller.getState();
			const settings = state.links?.settings;
			if (!settings) {
				return null;
			}
			return {
				attach(element) {
					element.setAttribute('aria-label', state.text.label(settings));
					const unbind = controller.bind(settings.id, element);
					const stop = controller.observe(
						element,
						state.deliveries.settingsLink
					);
					return () => {
						unbind();
						stop();
					};
				},
			};
		},
	};
};
