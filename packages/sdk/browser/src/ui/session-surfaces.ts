import type { PresentationAction } from '@inth/sdk-core';
import type { ConsentSession, PressResult } from '@inth/sdk-core/session';
import {
	bindControl,
	CONTROL_ATTRIBUTE,
	observeDelivery,
} from '@inth/sdk-ui/utils/envelope-binding';
import {
	containerLayout,
	createSurfaceText,
	deliveredBy,
	ENGLISH_SURFACE_TEXT,
	resolveSurfaceContainer,
	rightExercised,
	SAVE_CONTROL,
	settingsLinkDeliveries,
	surfaceActions,
	surfaceLinks,
	surfaceRows,
} from '@inth/sdk-ui/utils/envelope-surface';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceRow,
} from '@inth/sdk-ui/utils/envelope-surface';

import { dropRejection } from '../drop-rejection';
import { classes } from '../generated/styles';
import { h } from './dom';
import type {
	SessionFooter,
	SessionRow,
	SessionSurfaces,
	SurfaceContext,
} from './surface';

/** The session members the stock surfaces use. */
export type SurfaceSession = Pick<
	ConsentSession,
	'envelope' | 'view' | 'press' | 'set' | 'save' | 'subscribe' | 'markDelivered'
> & { bind?: (control: string, element: Element) => () => void };

const LIFT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Renders the stock banner, preference centre and trigger from a contract-2
 * session (impl/sdk.md §4.2): pass the result as `mountConsentUI`'s
 * `session`. Every press goes through the session; the surfaces bind each
 * control they render and mark notices delivered once visible (§4.6).
 *
 * @example
 * ```ts
 * const session = createConsentSession({ contract: 2, backendURL });
 * await session.start();
 * mountConsentUI(client, { session: createSessionSurfaces(session) });
 * ```
 */
// oxlint-disable-next-line max-lines-per-function -- One closure over the session, its draft and listeners.
export const createSessionSurfaces = function createSessionSurfaces(
	session: SurfaceSession
): SessionSurfaces {
	const draft = new Map<string, boolean>();
	const listeners = new Set<() => void>();
	const delivered = new Set<string>();
	let revision = 0;
	let confirm: { control: string; until: number } | null = null;

	const notify = function notify(): void {
		revision += 1;
		for (const listener of listeners) {
			listener();
		}
	};
	const env = (): SurfaceEnvelope | null => session.envelope;
	const text = () => createSurfaceText(session.view?.wording);
	const notices = () => session.view?.policy.notices ?? [];
	const container = (e: SurfaceEnvelope) =>
		resolveSurfaceContainer(
			e,
			typeof window === 'undefined' ? 1024 : window.innerWidth
		);
	const slotText = (id: string | undefined) =>
		id === undefined ? undefined : text().slot(`control.${id}`)?.text;

	const deliver = {
		markDelivered(target: string) {
			if (!delivered.has(target)) {
				delivered.add(target);
				session.markDelivered(target);
			}
		},
	};

	const press = async function press(
		id: string,
		options: Parameters<SurfaceSession['press']>[1]
	): Promise<PressResult> {
		const result = await session.press(id, options);
		if (result.ok && result.confirmationRequired) {
			confirm = {
				control: result.confirmationRequired.control,
				until: Date.now() + LIFT_WINDOW_MS,
			};
			notify();
		}
		return result;
	};

	/** Settings presses that go through close the preference centre. */
	const settle = async function settle(
		pending: Promise<PressResult>,
		ctx: SurfaceContext
	): Promise<void> {
		if ((await pending).ok) {
			draft.clear();
			ctx.client.closeDialog();
		}
	};

	/** Binds every rendered control and the surface root; footer buttons map through `controls`. */
	const attachAll = function attachAll(
		root: HTMLElement,
		controls: Partial<Record<PresentationAction, string>>,
		targets: readonly string[]
	): () => void {
		const cleanups = [bindControl(session, 'surface', root)];
		for (const button of root.querySelectorAll<HTMLElement>('[data-action]')) {
			const id = controls[button.dataset.action as PresentationAction];
			if (id !== undefined && id !== SAVE_CONTROL) {
				cleanups.push(bindControl(session, id, button));
			}
		}
		for (const element of root.querySelectorAll(`[${CONTROL_ATTRIBUTE}]`)) {
			const id = element.getAttribute(CONTROL_ATTRIBUTE);
			if (id) {
				cleanups.push(session.bind?.(id, element) ?? (() => undefined));
			}
		}
		cleanups.push(observeDelivery(deliver, root, targets));
		return () => {
			for (const cleanup of cleanups) {
				cleanup();
			}
		};
	};

	const link = function link(
		control: SurfaceControl,
		ctx: SurfaceContext,
		onclick: () => void,
		href?: string
	): HTMLElement {
		const label = text().label(control);
		const attrs = {
			[CONTROL_ATTRIBUTE]: control.id,
			class: ctx.noStyle ? '' : classes.banner.rightLink,
			'data-icon': control.icon,
			'data-testid': `consent-control-${control.id}`,
			onclick: (event: Event) => {
				if (href === undefined) {
					event.preventDefault();
				}
				onclick();
			},
		};
		return href === undefined
			? h('button', { ...attrs, type: 'button' }, label)
			: h('a', { ...attrs, href }, label);
	};

	const rightLink = function rightLink(
		control: SurfaceControl,
		ctx: SurfaceContext,
		source: 'banner' | 'dialog'
	): HTMLElement[] {
		const exercised = rightExercised(control);
		const status = exercised
			? h(
					'span',
					{
						'data-testid': `consent-control-status-${control.id}`,
						role: 'status',
					},
					slotText('status.exercised') ?? ENGLISH_SURFACE_TEXT.exercised
				)
			: null;
		const anchor = link(control, ctx, () => {
			if (!exercised) {
				dropRejection(press(control.id, { source }));
			} else if (source === 'dialog') {
				dropRejection(press(control.id, { lift: true, source }));
			} else {
				ctx.client.openDialog();
			}
		});
		return status ? [anchor, status] : [anchor];
	};

	/** Two-step lift (§10.7): the opt-in confirmation, open for 15 minutes after step 1. */
	const confirmation = function confirmation(): HTMLElement | null {
		if (!confirm || Date.now() > confirm.until) {
			confirm = null;
			return null;
		}
		const { control } = confirm;
		const done = () => {
			confirm = null;
			notify();
		};
		return h(
			'div',
			{ 'data-testid': 'consent-widget-confirm-lift', role: 'alert' },
			slotText('confirm.lift') ??
				'Confirm that you want to allow this again. ',
			h(
				'button',
				{
					onclick: async () => {
						await press(control, { lift: true, source: 'dialog' });
						done();
					},
					type: 'button',
				},
				slotText('confirm.lift.yes') ?? 'Confirm'
			),
			h('button', { onclick: done, type: 'button' }, slotText('close') ?? 'Cancel')
		);
	};

	const persistentLinks = function persistentLinks(
		e: SurfaceEnvelope,
		ctx: SurfaceContext,
		source: 'banner' | 'dialog',
		layer: 'first' | 'settings'
	): HTMLElement[] {
		const links = surfaceLinks(e);
		const out: HTMLElement[] = [];
		for (const right of links.rights) {
			if (layer === 'settings' || right.layer === 'first') {
				out.push(...rightLink(right, ctx, source));
			}
		}
		const nac = links.noticeAtCollection;
		if (nac) {
			const href =
				session.view?.legalLinks[nac.id] ??
				session.view?.legalLinks.privacyPolicy ??
				'#';
			out.push(link(nac, ctx, () => dropRejection(press(nac.id, { source })), href));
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
					text().label(links.signalStatus)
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

	const firstLayerExtras = function firstLayerExtras(
		e: SurfaceEnvelope,
		ctx: SurfaceContext
	): HTMLElement[] {
		const links = surfaceLinks(e);
		const out = persistentLinks(e, ctx, 'banner', 'first');
		for (const objection of links.objections.filter((c) => c.layer === 'first')) {
			out.push(
				h(
					'button',
					{
						[CONTROL_ATTRIBUTE]: objection.id,
						'aria-checked': String(objection.value === true),
						'aria-label': text().label(objection),
						class: ctx.noStyle ? '' : classes.switch.root,
						'data-size': ctx.noStyle ? undefined : 'small',
						'data-state': objection.value === true ? 'checked' : 'unchecked',
						onclick: () =>
							dropRejection(
								press(objection.id, {
									source: 'banner',
									value: objection.value !== true,
								})
							),
						role: 'switch',
						type: 'button',
					},
					h('span', { class: ctx.noStyle ? '' : classes.switch.track },
						h('span', { class: ctx.noStyle ? '' : classes.switch.thumb })
					)
				)
			);
		}
		if (links.close) {
			const { close } = links;
			out.push(
				h(
					'button',
					{
						[CONTROL_ATTRIBUTE]: close.id,
						'aria-label': text().label(close, 'Close'),
						class: ctx.noStyle ? '' : classes.dialog.closeButton,
						'data-testid': 'consent-banner-close-button',
						onclick: () =>
							dropRejection(session.press(close.id, { source: 'banner' })),
						type: 'button',
					},
					'×'
				)
			);
		}
		return out;
	};

	const footer = function footer(
		e: SurfaceEnvelope,
		layer: 'first' | 'settings'
	): Omit<SessionFooter, 'extras' | 'attach'> & {
		controls: Partial<Record<PresentationAction, string>>;
	} {
		const actions = surfaceActions(e, layer);
		const source = layer === 'first' ? 'banner' : 'dialog';
		return {
			...actions,
			label: (action) => slotText(actions.controls[action]),
			onAction(action, ctx) {
				const id = actions.controls[action];
				if (action === 'customize') {
					ctx.client.openDialog();
				}
				if (action === 'save') {
					dropRejection(settle(session.save({ source }), ctx));
				} else if (id !== undefined && layer === 'settings') {
					dropRejection(settle(session.press(id, { source }), ctx));
				} else if (id !== undefined) {
					dropRejection(session.press(id, { source }));
				}
			},
		};
	};

	const toSessionRow = function toSessionRow(row: SurfaceRow): SessionRow {
		const t = text();
		return {
			checked: row.checked,
			children: row.children.map(toSessionRow),
			disabled: row.disabled,
			id: row.control.id,
			note: row.needsGuardian
				? (t.slot('note.needs-guardian')?.text ?? ENGLISH_SURFACE_TEXT.needsGuardian)
				: undefined,
			title: t.label(row.control, row.control.operation ?? row.control.id),
		};
	};

	return {
		banner() {
			const e = env();
			if (!e || e.firstLayer === 'none') {
				return null;
			}
			const t = text();
			const layout = containerLayout(container(e));
			const f = footer(e, 'first');
			return {
				...f,
				attach: (root) =>
					attachAll(root, f.controls, [
						...deliveredBy(e, notices(), 'first-layer'),
						...(surfaceLinks(e).noticeAtCollection
							? deliveredBy(e, notices(), 'persistent-link')
							: []),
					]),
				description: t.slot('firstLayer.description')?.text,
				extras: (ctx) => firstLayerExtras(e, ctx),
				position: layout.position,
				title: t.slot('firstLayer.title')?.text,
				variant: layout.variant,
			};
		},
		key() {
			const e = env();
			return e ? `${e.hash}|${container(e)}|${revision}` : `none|${revision}`;
		},
		preferences() {
			const e = env();
			if (!e) {
				return null;
			}
			const f = footer(e, 'settings');
			const t = text();
			const objections = surfaceLinks(e).objections.map(
				(c): SessionRow => ({
					checked: c.value === true,
					children: [],
					disabled: c.disabled === true,
					id: c.id,
					note: undefined,
					title: t.label(c, c.operation ?? c.id),
				})
			);
			return {
				...f,
				attach: (root) =>
					attachAll(
						root,
						f.controls,
						surfaceLinks(e).noticeAtCollection
							? deliveredBy(e, notices(), 'persistent-link')
							: []
					),
				extras: (ctx) => {
					const panel = confirmation();
					return [
						...persistentLinks(e, ctx, 'dialog', 'settings'),
						...(panel ? [panel] : []),
					];
				},
				rows: [...surfaceRows(e, draft).map(toSessionRow), ...objections],
				toggle(id, value) {
					const control = e.controls.find((c) => c.id === id);
					if (
						control?.kind === 'objection-switch' ||
						control?.kind === 'consent-step'
					) {
						dropRejection(session.press(id, { source: 'dialog', value }));
						return;
					}
					draft.set(id, value);
					session.set(id, value);
					notify();
				},
			};
		},
		subscribe(listener) {
			listeners.add(listener);
			const unsubscribe = session.subscribe(listener);
			const resize = () => listener();
			if (typeof window !== 'undefined') {
				window.addEventListener('resize', resize);
			}
			return () => {
				listeners.delete(listener);
				unsubscribe();
				if (typeof window !== 'undefined') {
					window.removeEventListener('resize', resize);
				}
			};
		},
		trigger() {
			const e = env();
			const settings = e && surfaceLinks(e).settings;
			if (!e || !settings) {
				return null;
			}
			return {
				attach(element) {
					element.setAttribute('aria-label', text().label(settings));
					const unbind = bindControl(session, settings.id, element);
					const stop = observeDelivery(deliver, element, [
						...settingsLinkDeliveries(e, notices()),
						...deliveredBy(e, notices(), 'persistent-link'),
					]);
					return () => {
						unbind();
						stop();
					};
				},
			};
		},
	};
};
