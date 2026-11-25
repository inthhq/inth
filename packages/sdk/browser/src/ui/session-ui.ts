import type {
	PresentationAction,
	ResolvedConsentPresentation,
} from '@inth/sdk-core';
import { generateThemeCSS } from '@inth/sdk-ui/theme';
import type { Theme } from '@inth/sdk-ui/theme';
import { CONTROL_ATTRIBUTE } from '@inth/sdk-ui/utils/envelope-binding';
import { createSurfaceController } from '@inth/sdk-ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceRowView,
	SurfaceState,
} from '@inth/sdk-ui/utils/envelope-controller';
import {
	SESSION_CLASSES,
	SESSION_CSS,
} from '@inth/sdk-ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk-ui/utils/envelope-surface';
import {
	OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk-ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk-ui/utils/text-direction';

import { dropRejection } from '../drop-rejection';
import { classes, stylesheet } from '../generated/styles';
import { renderActionFooter } from './actions';
import { cx, h } from './dom';
import { createUIRoot } from './root';

/** The session members the stock surfaces use. */
export type SurfaceSession = ControllerSession;

export interface SessionUIOptions {
	/** Where the UI host goes. Defaults to `document.body`. */
	container?: string | HTMLElement;
	/** Render inside a shadow root. Defaults to `true`. */
	shadow?: boolean;
	colorScheme?: 'light' | 'dark' | 'system' | null;
	theme?: Theme;
	/** Extra CSS for the UI root. */
	css?: string;
	/** Add the stock stylesheet. Defaults to `true`; class names stay either way. */
	styles?: boolean;
	noStyle?: boolean;
	nonce?: string;
	/**
	 * The banner. `false` leaves it to the page; the required links
	 * (§4.2) still render.
	 */
	banner?: boolean;
	/** The settings surface. `false` leaves it to the page; the required links still render. */
	dialog?: boolean;
	/**
	 * Replacement text for unlocked wording slots, by slot id. A locked
	 * slot keeps the pack's text (§5.3).
	 */
	text?: Readonly<Record<string, string>>;
}

export interface SessionUIHandle {
	host: HTMLElement;
	controller: SurfaceController;
	openSettings: () => void;
	destroy: () => void;
}

const { banner: bannerStyles, dialog: dialogStyles } = classes;

const resolveContainer = (container: SessionUIOptions['container']) => {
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

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The CPPA icon in its official colours (§4.6 icon). */
const optOutIcon = (noStyle: boolean): SVGSVGElement => {
	const icon = document.createElementNS(SVG_NS, 'svg');
	icon.setAttribute('viewBox', OPT_OUT_ICON.viewBox);
	icon.setAttribute('width', String(OPT_OUT_ICON.width));
	icon.setAttribute('height', String(OPT_OUT_ICON.height));
	icon.setAttribute('aria-hidden', 'true');
	icon.setAttribute('focusable', 'false');
	icon.setAttribute('data-testid', 'consent-opt-out-icon');
	if (!noStyle) {
		icon.setAttribute('class', SESSION_CLASSES.optOutIcon);
	}
	for (const { d, fill } of OPT_OUT_ICON.paths) {
		const path = document.createElementNS(SVG_NS, 'path');
		path.setAttribute('d', d);
		path.setAttribute('fill', fill);
		icon.append(path);
	}
	return icon;
};

/** `lang` and `dir` for text in a language other than the surface's (§5.4). */
const langOf = (label: SurfaceLabel | null, surface: string) =>
	label && label.lang !== surface
		? { dir: getTextDirection(label.lang), lang: label.lang }
		: {};

/**
 * Renders the stock banner, settings and required links from a contract-2
 * session (impl/sdk.md §4.2). The required links (rights, the notice at
 * collection, the signal line and the settings link carrying an objectable
 * notice) mount whatever `banner` and `dialog` say. Contract 1 keeps
 * `mountConsentUI`.
 *
 * @example
 * ```ts
 * const session = createConsentSession({ contract: 2, backendURL });
 * await session.start();
 * mountSessionUI(session);
 * ```
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One renderer over the controller's state.
export const mountSessionUI = function mountSessionUI(
	session: SurfaceSession,
	options: SessionUIOptions = {}
): SessionUIHandle {
	const noStyle = options.noStyle ?? false;
	const reported = new Set<string>();
	const overrides = options.text ?? {};
	const textSession: SurfaceSession = Object.assign(
		Object.create(session) as SurfaceSession,
		{
			slotText(slot: string) {
				const own = session.slotText(slot);
				const code = overrides[slot];
				if (code === undefined || own === null) {
					return own;
				}
				if (own.locked) {
					if (!reported.has(slot)) {
						reported.add(slot);
						console.error(
							`@inth/sdk: wording slot ${slot} is locked; the pack's text stays.`
						);
					}
					return own;
				}
				return { ...own, text: code };
			},
		}
	);
	const controller = createSurfaceController(textSession, {
		viewportWidth: window.innerWidth,
	});
	const styleText = [
		noStyle || options.styles === false ? '' : `${stylesheet}\n${SESSION_CSS}`,
		options.theme ? generateThemeCSS(options.theme) : '',
		options.css ?? '',
	]
		.filter(Boolean)
		.join('\n');
	const ui = createUIRoot(
		resolveContainer(options.container),
		{ colorScheme: options.colorScheme, shadow: options.shadow },
		styleText,
		options.nonce
	);
	const linksRegion = h('div');
	const bannerRegion = h('div');
	const dialogRegion = h('div');
	ui.themeRoot.append(bannerRegion, dialogRegion, linksRegion);
	let settingsOpen = false;
	let cleanups: (() => void)[] = [];

	// Settings open and close outside the controller's state; `paint` redraws for them.
	const repaint = { paint: (): void => undefined };
	const host: SurfaceHost = {
		closeSettings() {
			settingsOpen = false;
			repaint.paint();
		},
		openSettings() {
			settingsOpen = true;
			repaint.paint();
		},
	};

	const bound = function bound<T extends Element>(
		control: string,
		element: T
	): T {
		cleanups.push(controller.bind(control, element));
		return element;
	};

	const carrying = function carrying<T extends Element>(
		carrier: CarrierId,
		element: T
	): T {
		element.setAttribute('data-inth-carrier', carrier);
		return element;
	};

	const label = (state: SurfaceState, control: SurfaceControl, text: string) =>
		h('span', langOf(state.text.labelOf(control), state.text.language), text);

	const linkButton = function linkButton(
		state: SurfaceState,
		control: SurfaceControl,
		text: string,
		onclick: () => void,
		href?: string
	): HTMLElement {
		const attrs = {
			class: noStyle ? '' : bannerStyles.rightLink,
			'data-testid': `consent-control-${control.id}`,
			onclick,
		};
		const children = [
			label(state, control, text),
			control.icon === OPT_OUT_ICON_KIND ? optOutIcon(noStyle) : null,
		];
		return bound(
			control.id,
			href === undefined
				? h('button', { ...attrs, type: 'button' }, ...children)
				: h('a', { ...attrs, href }, ...children)
		);
	};

	const status = (state: SurfaceState, id: string) =>
		h(
			'span',
			{ 'data-testid': `consent-control-status-${id}`, role: 'status' },
			state.exercisedText
		);

	const switchButton = function switchButton(
		row: Pick<SurfaceRowView, 'id' | 'checked' | 'disabled' | 'title'>,
		onToggle: () => void
	): HTMLElement {
		return bound(
			row.id,
			h(
				'button',
				{
					'aria-checked': String(row.checked),
					'aria-label': row.title,
					class: noStyle ? '' : classes.switch.root,
					'data-size': noStyle ? undefined : 'small',
					'data-state': row.checked ? 'checked' : 'unchecked',
					disabled: row.disabled,
					onclick: onToggle,
					role: 'switch',
					type: 'button',
				},
				h(
					'span',
					{ class: noStyle ? '' : classes.switch.track },
					h('span', { class: noStyle ? '' : classes.switch.thumb })
				)
			)
		);
	};

	/** The required links, on every page (§4.2). */
	const renderLinks = function renderLinks(state: SurfaceState): HTMLElement[] {
		const { persistent, text, view } = state;
		const out: HTMLElement[] = [];
		const { settings } = persistent;
		if (settings) {
			out.push(
				carrying(
					'settingsLink',
					linkButton(state, settings, text.label(settings), () =>
						host.openSettings()
					)
				)
			);
		}
		for (const right of persistent.rights) {
			out.push(
				linkButton(state, right, text.label(right), () =>
					controller.pressRight(right.id, 'first', host, undefined, view)
				)
			);
			if ((right.exercised?.length ?? 0) > 0) {
				out.push(status(state, right.id));
			}
		}
		const nac = persistent.noticeAtCollection;
		if (nac) {
			out.push(
				carrying(
					'noticeAtCollection',
					linkButton(
						state,
						nac,
						text.label(nac),
						() =>
							dropRejection(
								controller.press(nac.id, { source: 'banner' }, view)
							),
						state.noticeHref
					)
				)
			);
		}
		const signal = persistent.signalStatus;
		if (signal) {
			out.push(
				bound(
					signal.id,
					h(
						'span',
						{ 'data-testid': 'consent-control-signal-status', role: 'status' },
						label(state, signal, text.label(signal))
					)
				)
			);
		}
		return out.length === 0
			? []
			: [
					h(
						'nav',
						{
							'aria-label': text.slot('settingsLink.label')?.text,
							class: noStyle
								? ''
								: cx(SESSION_CLASSES.persistentLinks, bannerStyles.rights),
							'data-testid': 'consent-persistent-links',
							dir: text.dir,
							lang: text.language,
						},
						...out
					),
				];
	};

	const footer = function footer(
		state: SurfaceState,
		layer: 'first' | 'settings',
		testIdPrefix: string
	): HTMLElement | null {
		const actions = layer === 'first' ? state.first : state.settings;
		if (!actions) {
			return null;
		}
		const view = layer === 'first' ? (state.banner?.view ?? null) : state.view;
		const element = renderActionFooter({
			actions: {
				...actions,
				direction: 'row',
				shouldFillActions: false,
			} as unknown as ResolvedConsentPresentation,
			buttonTestId: (action) => `${testIdPrefix}-${action}-button`,
			footerClassName:
				layer === 'first' ? bannerStyles.footer : classes.manager.footer,
			footerSlot:
				layer === 'first' ? 'consentBannerFooter' : 'consentWidgetFooter',
			label: (action: PresentationAction) => state.labels[action] ?? action,
			noStyle,
			onAction: (action) => controller.act(action, layer, host, view),
			slot: (el) => el,
			subGroupTestId: `${testIdPrefix}-sub-group`,
			testId: `${testIdPrefix}-root`,
			theme: options.theme,
		});
		for (const button of element.querySelectorAll<HTMLElement>(
			'[data-action]'
		)) {
			const id = actions.controls[button.dataset.action as PresentationAction];
			if (id !== undefined && id !== 'save') {
				bound(id, button);
			}
		}
		// One style and one size rule for an equal-weight group (§4.6).
		const equal = [
			...element.querySelectorAll<HTMLElement>('[data-action]'),
		].filter((b) =>
			actions.equal.includes(b.dataset.action as PresentationAction)
		);
		const [lead] = equal;
		if (lead) {
			for (const button of equal) {
				button.dataset.variant = lead.dataset.variant;
				button.dataset.mode = lead.dataset.mode;
			}
			if (!noStyle) {
				lead.parentElement?.classList.add(SESSION_CLASSES.equalWeight);
			}
		}
		return element;
	};

	/** The banner's first-layer rights, objection switches and close. */
	const bannerExtras = function bannerExtras(
		state: SurfaceState,
		shown: NonNullable<SurfaceState['banner']>
	): HTMLElement[] {
		const { text } = state;
		const extras: HTMLElement[] = [];
		for (const right of shown.rights) {
			extras.push(
				linkButton(state, right, text.label(right), () =>
					controller.pressRight(right.id, 'first', host, undefined, shown.view)
				)
			);
		}
		for (const objection of shown.objections) {
			const title = text.label(objection);
			extras.push(
				carrying(
					`objection:${objection.id}`,
					h(
						'label',
						{ 'data-testid': `consent-banner-objection-${objection.id}` },
						switchButton(
							{
								checked: objection.value === true,
								disabled: objection.disabled === true,
								id: objection.id,
								title,
							},
							() =>
								dropRejection(
									controller.press(
										objection.id,
										{ source: 'banner', value: objection.value !== true },
										shown.view
									)
								)
						),
						label(state, objection, title)
					)
				)
			);
		}
		if (shown.close) {
			extras.push(
				bound(
					shown.close.id,
					h(
						'button',
						{
							'aria-label': text.label(shown.close, state.closeText),
							class: noStyle ? '' : dialogStyles.closeButton,
							'data-testid': 'consent-banner-close-button',
							onclick: () => controller.close(shown.view),
							type: 'button',
						},
						'×'
					)
				)
			);
		}
		return extras;
	};

	const bannerHeader = function bannerHeader(
		state: SurfaceState,
		shown: NonNullable<SurfaceState['banner']>
	): HTMLElement {
		const { text } = state;
		return h(
			'div',
			{ class: noStyle ? '' : bannerStyles.header },
			shown.title
				? h(
						'h2',
						{
							class: noStyle ? '' : bannerStyles.title,
							'data-testid': 'consent-banner-title',
							...langOf(shown.title, text.language),
						},
						shown.title.text
					)
				: null,
			shown.body
				? carrying(
						'firstLayer',
						h(
							'div',
							{
								class: noStyle ? '' : bannerStyles.description,
								'data-context': 'banner',
								'data-testid': 'consent-banner-description',
								...langOf(shown.body, text.language),
							},
							shown.body.text
						)
					)
				: null
		);
	};

	const renderBanner = function renderBanner(
		state: SurfaceState
	): HTMLElement[] {
		const shown = state.banner;
		if (options.banner === false || !shown || settingsOpen || !state.layout) {
			return [];
		}
		const { text } = state;
		const extras = bannerExtras(state, shown);
		const card = h(
			'div',
			{
				'aria-label': shown.title?.text,
				'aria-modal': state.blocking ? 'true' : undefined,
				class: noStyle ? '' : bannerStyles.card,
				'data-testid': 'consent-banner-card',
				role: state.blocking ? 'dialog' : 'region',
			},
			bannerHeader(state, shown),
			footer(state, 'first', 'consent-banner-footer'),
			extras.length > 0
				? h(
						'div',
						{
							class: noStyle ? '' : bannerStyles.rights,
							'data-testid': 'consent-banner-links',
						},
						...extras
					)
				: null
		);
		const root = bound(
			'surface',
			h(
				'div',
				{
					class: noStyle
						? ''
						: cx(bannerStyles.root, bannerStyles.bannerVisible),
					'data-blocking': String(state.blocking),
					'data-container': state.container ?? undefined,
					'data-position': state.layout.position,
					'data-testid': 'consent-banner-root',
					'data-variant': state.layout.variant,
					dir: text.dir,
					lang: text.language,
				},
				h('div', { class: noStyle ? '' : bannerStyles.cardShell }, card)
			)
		);
		return state.blocking
			? [
					h('div', {
						'aria-hidden': 'true',
						class: noStyle
							? ''
							: cx(bannerStyles.overlay, bannerStyles.overlayVisible),
						'data-testid': 'consent-banner-overlay',
					}),
					root,
				]
			: [root];
	};

	const renderRow = function renderRow(
		state: SurfaceState,
		row: SurfaceRowView
	): HTMLElement {
		return h(
			'div',
			{
				class: noStyle ? '' : classes.accordion.item,
				'data-testid': `consent-widget-row-${row.id}`,
			},
			h(
				'div',
				{ class: noStyle ? '' : classes.accordion.triggerRow },
				h(
					'span',
					{
						class: noStyle ? '' : classes.accordion.title,
						...langOf(
							{ lang: row.lang, locked: false, text: row.title },
							state.text.language
						),
					},
					row.title
				),
				switchButton(row, () =>
					controller.toggle(row.id, !row.checked, state.view)
				)
			),
			row.note || row.children.length > 0
				? h(
						'div',
						{
							class: noStyle ? '' : classes.accordion.list,
							'data-testid': `consent-widget-nested-${row.id}`,
						},
						row.note ? h('p', {}, row.note) : null,
						...row.children.map((child) => renderRow(state, child))
					)
				: null
		);
	};

	const renderSettings = function renderSettings(
		state: SurfaceState
	): HTMLElement[] {
		if (options.dialog === false || !settingsOpen || !state.envelope) {
			return [];
		}
		const { text, view } = state;
		const rights: HTMLElement[] = [];
		for (const entry of state.rightEntries) {
			const { control, right } = entry;
			rights.push(
				linkButton(state, control, entry.label, () =>
					controller.pressRight(control.id, 'settings', host, right, view)
				)
			);
			if (entry.exercised) {
				rights.push(
					status(state, control.id),
					h(
						'button',
						{
							'data-testid': `consent-control-lift-${right}`,
							onclick: () => controller.lift(control.id, right, view),
							type: 'button',
						},
						state.liftText
					)
				);
			}
		}
		const { confirm } = state;
		const content = bound(
			'surface',
			h(
				'div',
				{
					'aria-label':
						text.slot('settingsLink.label')?.text ?? state.labels.customize,
					'aria-modal': 'true',
					class: noStyle
						? ''
						: cx(dialogStyles.container, dialogStyles.contentVisible),
					'data-container': state.container ?? undefined,
					'data-state': 'open',
					'data-testid': 'consent-dialog-root',
					dir: text.dir,
					lang: text.language,
					role: 'dialog',
				},
				h(
					'div',
					{
						class: noStyle ? '' : dialogStyles.card,
						'data-testid': 'consent-dialog-card',
					},
					h(
						'div',
						{ class: noStyle ? '' : dialogStyles.headerWrapper },
						h(
							'button',
							{
								'aria-label': state.cancelText,
								class: noStyle ? '' : dialogStyles.closeButton,
								'data-testid': 'consent-dialog-cancel',
								onclick: () => controller.closeSettings(host),
								type: 'button',
							},
							'×'
						)
					),
					h(
						'div',
						{
							class: noStyle ? '' : dialogStyles.content,
							'data-testid': 'consent-dialog-content',
						},
						h(
							'div',
							{ class: noStyle ? '' : classes.accordion.list },
							...state.rowViews.map((row) => renderRow(state, row))
						),
						footer(state, 'settings', 'consent-widget-footer'),
						rights.length > 0
							? h(
									'div',
									{
										class: noStyle ? '' : bannerStyles.rights,
										'data-testid': 'consent-dialog-links',
									},
									...rights
								)
							: null,
						confirm
							? h(
									'div',
									{
										'data-deadline': new Date(confirm.deadline).toISOString(),
										'data-testid': 'consent-widget-confirm-lift',
										role: 'alert',
									},
									state.confirmText,
									' ',
									h(
										'time',
										{ dateTime: new Date(confirm.deadline).toISOString() },
										new Date(confirm.deadline).toLocaleTimeString(
											text.language,
											{
												hour: '2-digit',
												minute: '2-digit',
											}
										)
									),
									h(
										'button',
										{
											'data-testid': 'consent-widget-confirm-lift-yes',
											onclick: () =>
												dropRejection(controller.confirmLift(view)),
											type: 'button',
										},
										state.confirmYesText
									),
									h(
										'button',
										{
											'data-testid': 'consent-widget-confirm-lift-cancel',
											onclick: () => controller.cancelLift(),
											type: 'button',
										},
										state.cancelText
									)
								)
							: null
					)
				)
			)
		);
		return [
			h('div', {
				'aria-hidden': 'true',
				class: noStyle
					? ''
					: cx(dialogStyles.overlay, dialogStyles.overlayVisible),
			}),
			h(
				'div',
				{
					class: noStyle
						? ''
						: cx(dialogStyles.root, dialogStyles.dialogVisible),
				},
				content
			),
		];
	};

	const focusKey = (element: Element | null) =>
		element?.getAttribute(CONTROL_ATTRIBUTE) ??
		element?.getAttribute('data-testid');

	const render = function render(): void {
		const active =
			ui.root instanceof ShadowRoot
				? ui.root.activeElement
				: document.activeElement;
		const key = active && ui.root.contains(active) ? focusKey(active) : null;
		for (const cleanup of cleanups) {
			cleanup();
		}
		cleanups = [];
		const state = controller.getState();
		bannerRegion.replaceChildren(...renderBanner(state));
		dialogRegion.replaceChildren(...renderSettings(state));
		linksRegion.replaceChildren(...renderLinks(state));
		for (const element of ui.themeRoot.querySelectorAll(
			'[data-inth-carrier]'
		)) {
			cleanups.push(
				controller.observe(
					element.getAttribute('data-inth-carrier') as CarrierId,
					element
				)
			);
		}
		if (key) {
			ui.themeRoot
				.querySelector<HTMLElement>(
					`[${CONTROL_ATTRIBUTE}="${key}"],[data-testid="${key}"]`
				)
				?.focus();
		}
	};

	// Escape closes settings and records nothing; it never dismisses a banner.
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && settingsOpen) {
			controller.closeSettings(host);
		}
	};
	document.addEventListener('keydown', onKeyDown);
	repaint.paint = render;
	const unsubscribe = controller.subscribe(render);
	render();

	return {
		controller,
		destroy() {
			document.removeEventListener('keydown', onKeyDown);
			unsubscribe();
			for (const cleanup of cleanups) {
				cleanup();
			}
			controller.dispose();
			ui.releaseScheme();
			ui.host.remove();
		},
		host: ui.host,
		openSettings: () => host.openSettings(),
	};
};
