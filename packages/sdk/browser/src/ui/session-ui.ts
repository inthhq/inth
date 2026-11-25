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
	BANNER_OPEN_ATTRIBUTE,
	SESSION_CLASSES,
	SESSION_CSS,
} from '@inth/sdk-ui/utils/envelope-styles';
import { slotOf } from '@inth/sdk-ui/utils/envelope-surface';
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

interface SessionUIBaseOptions {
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
	/**
	 * Replacement text for unlocked wording slots, by slot id. A locked
	 * slot keeps the pack's text (§5.3). Replaced notice text delivers
	 * nothing until acts can record it as a code label.
	 */
	text?: Readonly<Record<string, string>>;
}

export type SessionUIOptions = SessionUIBaseOptions &
	(
		| {
				/** The settings surface. Defaults to `true`. */
				dialog?: true;
				onOpenSettings?: never;
		  }
		| {
				/** `false` leaves settings to the page; the required links still render. */
				dialog: false;
				/**
				 * Opens the page's own settings, which must render every
				 * objection switch (§4.6). The settings link and the banner's
				 * settings button call it; without it the settings link
				 * delivers nothing.
				 */
				onOpenSettings: () => void;
		  }
	);

export interface SessionUIHandle {
	host: HTMLElement;
	controller: SurfaceController;
	openSettings: () => void;
	destroy: () => void;
}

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
const SURFACE_ATTRIBUTE = 'data-inth-surface';
const CARRIER_ATTRIBUTE = 'data-inth-carrier';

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

const keyOf = (node: Node): string =>
	node instanceof Element
		? `${node.tagName}#${node.getAttribute('data-testid') ?? node.getAttribute(CONTROL_ATTRIBUTE) ?? ''}`
		: `#${node.nodeType}`;

/**
 * Updates `parent`'s children in place to match `next`: an element with
 * the same tag and test id (or control) is kept and patched, so focus and
 * a press in progress survive a state change. Listeners stay those of the
 * kept element; every handler here reads the state when it runs.
 */
const morphChildren = function morphChildren(
	parent: Element,
	next: readonly Node[]
): void {
	const pool = new Map<string, Node[]>();
	for (const child of parent.childNodes) {
		const key = keyOf(child);
		pool.set(key, [...(pool.get(key) ?? []), child]);
	}
	const kept = next.map((node) => {
		const match = pool.get(keyOf(node))?.shift();
		if (match === undefined) {
			return node;
		}
		// oxlint-disable-next-line typescript/no-use-before-define -- Mutual recursion.
		morph(match, node);
		return match;
	});
	for (const rest of pool.values()) {
		for (const node of rest) {
			node.parentNode?.removeChild(node);
		}
	}
	for (const [index, node] of kept.entries()) {
		if (parent.childNodes[index] !== node) {
			parent.insertBefore(node, parent.childNodes[index] ?? null);
		}
	}
};

const morph = function morph(from: Node, to: Node): void {
	if (!(from instanceof Element && to instanceof Element)) {
		if (from.nodeValue !== to.nodeValue) {
			from.nodeValue = to.nodeValue;
		}
		return;
	}
	for (const { name } of [...from.attributes]) {
		if (!to.hasAttribute(name)) {
			from.removeAttribute(name);
		}
	}
	for (const { name, value } of to.attributes) {
		if (from.getAttribute(name) !== value) {
			from.setAttribute(name, value);
		}
	}
	if (from instanceof HTMLButtonElement && to instanceof HTMLButtonElement) {
		from.disabled = to.disabled;
	}
	morphChildren(from, [...to.childNodes]);
};

const FOCUSABLE =
	'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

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
	const { banner: bannerStyles, dialog: dialogStyles } = classes;
	const noStyle = options.noStyle ?? false;
	const ownSettings = options.dialog !== false;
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
				// Locked when the slot is, or a control the envelope locks reads it.
				const env = session.envelope;
				if (
					own.locked ||
					env?.controls.some((c) => c.locked && slotOf(c) === slot)
				) {
					if (!reported.has(slot)) {
						reported.add(slot);
						console.error(
							`@inth/sdk: wording slot ${slot} is locked; the pack's text stays.`
						);
					}
					return own;
				}
				return { ...own, code: true, text: code };
			},
		}
	);
	const controller = createSurfaceController(textSession, {
		viewportWidth: window.innerWidth,
	});
	const openOwn = ownSettings ? undefined : options.onOpenSettings;
	if (!(ownSettings || openOwn)) {
		console.error(
			'@inth/sdk: mountSessionUI with dialog: false needs onOpenSettings; the settings link delivers nothing without it.'
		);
	}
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
	const bannerRegion = h('div');
	const linksRegion = h('div');
	const dialogRegion = h('div');
	// The links before the dialog: at equal z-index the dialog's overlay covers them.
	ui.themeRoot.append(bannerRegion, linksRegion, dialogRegion);
	let settingsOpen = false;
	// What had focus when settings opened, by test id or control: the banner holding it unmounts meanwhile.
	let opener: string | null = null;
	const bindings = new Map<Element, { key: string; stop: () => void }>();

	// Settings open and close outside the controller's state; `paint` redraws for them.
	const repaint = { paint: (): void => undefined };
	const activeElement = () =>
		ui.root instanceof ShadowRoot
			? (ui.root.activeElement as HTMLElement | null)
			: (document.activeElement as HTMLElement | null);
	const host: SurfaceHost = {
		closeSettings() {
			if (!settingsOpen) {
				return;
			}
			settingsOpen = false;
			repaint.paint();
			if (opener) {
				ui.themeRoot.querySelector<HTMLElement>(opener)?.focus();
			}
			opener = null;
		},
		openSettings() {
			if (!ownSettings) {
				openOwn?.();
				return;
			}
			if (settingsOpen) {
				return;
			}
			const active = activeElement();
			const testId = active?.getAttribute('data-testid');
			const control = active?.getAttribute(CONTROL_ATTRIBUTE);
			const quoted = (value: string) => value.replaceAll(/["\\]/gu, '\\$&');
			opener = null;
			if (testId) {
				opener = `[data-testid="${quoted(testId)}"]`;
			} else if (control) {
				opener = `[${CONTROL_ATTRIBUTE}="${quoted(control)}"]`;
			}
			settingsOpen = true;
			controller.settingsOpened();
			repaint.paint();
			dialogRegion
				.querySelector<HTMLElement>(
					`[data-testid="consent-dialog-content"] ${FOCUSABLE}`
				)
				?.focus();
		},
	};
	const now = () => controller.getState();

	const bound = <T extends Element>(control: string, element: T): T => {
		element.setAttribute(
			control === 'surface' ? SURFACE_ATTRIBUTE : CONTROL_ATTRIBUTE,
			control === 'surface' ? '' : control
		);
		return element;
	};

	const carrying = <T extends Element>(carrier: CarrierId, element: T): T => {
		element.setAttribute(CARRIER_ATTRIBUTE, carrier);
		return element;
	};

	const label = (state: SurfaceState, control: SurfaceControl, text: string) =>
		h('span', langOf(state.text.labelOf(control), state.text.language), text);

	const linkButton = function linkButton(
		state: SurfaceState,
		control: SurfaceControl,
		text: string,
		testId: string,
		onclick: () => void,
		href?: string
	): HTMLElement {
		const attrs = {
			class: noStyle ? '' : bannerStyles.rightLink,
			'data-testid': testId,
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
			'output',
			{ 'data-testid': `consent-control-status-${id}` },
			' ',
			state.exercisedText
		);

	const switchButton = function switchButton(
		row: Pick<SurfaceRowView, 'id' | 'checked' | 'disabled' | 'title'>,
		testId: string,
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
					'data-slot': 'switch',
					'data-state': row.checked ? 'checked' : 'unchecked',
					'data-testid': testId,
					disabled: row.disabled,
					onclick: onToggle,
					role: 'switch',
					type: 'button',
				},
				h(
					'span',
					{
						class: noStyle ? '' : classes.switch.track,
						'data-slot': 'switch-track',
					},
					h('span', {
						class: noStyle ? '' : classes.switch.thumb,
						'data-slot': 'switch-thumb',
					})
				)
			)
		);
	};

	/** The required links, on every page (§4.2). */
	const renderLinks = function renderLinks(state: SurfaceState): HTMLElement[] {
		const { persistent, text } = state;
		const out: HTMLElement[] = [];
		const { settings } = persistent;
		if (settings) {
			const link = linkButton(
				state,
				settings,
				text.label(settings),
				`consent-control-${settings.id}`,
				() => host.openSettings()
			);
			// The link delivers its notice only when it reaches the objection switches (§4.6).
			out.push(ownSettings || openOwn ? carrying('settingsLink', link) : link);
		}
		for (const right of persistent.rights) {
			out.push(
				h(
					'span',
					{},
					linkButton(
						state,
						right,
						text.label(right),
						`consent-control-${right.id}`,
						() => now().persistent.actions.pressRight(right.id, host)
					),
					(right.exercised?.length ?? 0) > 0 ? status(state, right.id) : null
				)
			);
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
						`consent-control-${nac.id}`,
						() => dropRejection(now().persistent.actions.press(nac.id)),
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
						'output',
						{ 'data-testid': 'consent-control-signal-status' },
						label(state, signal, text.label(signal))
					)
				)
			);
		}
		if (out.length === 0) {
			return [];
		}
		const nav = h(
			'nav',
			{
				'aria-label': persistent.label,
				class: noStyle
					? ''
					: cx(SESSION_CLASSES.persistentLinks, bannerStyles.rights),
				'data-testid': 'consent-persistent-links',
				dir: text.dir,
				lang: text.language,
			},
			...out
		);
		if (state.banner !== null && options.banner !== false) {
			nav.setAttribute(BANNER_OPEN_ATTRIBUTE, '');
		}
		return [nav];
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
			onAction: (action) => {
				const current = now();
				(layer === 'first' ? current.banner?.actions : current.actions)?.act(
					action,
					host
				);
			},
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

	/** A surface's links group (§4.2): rights, objection switches, close, then the lift confirmation. */
	const linksBox = (testId: string, children: (Node | null)[]) =>
		children.some(Boolean)
			? h(
					'div',
					{ class: noStyle ? '' : bannerStyles.rights, 'data-testid': testId },
					...children
				)
			: null;

	/** The banner's first-layer rights, objection switches and close. */
	const bannerLinks = function bannerLinks(
		state: SurfaceState,
		shown: NonNullable<SurfaceState['banner']>
	): HTMLElement | null {
		const { text } = state;
		return linksBox('consent-banner-links', [
			...shown.rights.map((right) =>
				h(
					'span',
					{},
					linkButton(
						state,
						right,
						text.label(right),
						`consent-banner-right-link-${right.id}`,
						() => now().banner?.actions.pressRight(right.id, host)
					),
					(right.exercised?.length ?? 0) > 0 ? status(state, right.id) : null
				)
			),
			...shown.objections.map((objection) =>
				carrying(
					`objection:${objection.id}`,
					switchButton(
						{
							checked: objection.value === true,
							disabled: objection.disabled === true,
							id: objection.id,
							title: text.label(objection),
						},
						`consent-banner-objection-${objection.id}`,
						() => {
							const live = now().banner;
							const current = live?.objections.find(
								(c) => c.id === objection.id
							);
							dropRejection(
								live?.actions.press(objection.id, {
									value: current?.value !== true,
								}) ?? Promise.resolve()
							);
						}
					)
				)
			),
			shown.close
				? linkButton(
						state,
						shown.close,
						text.label(shown.close, state.closeText),
						'consent-banner-right-link-close',
						() => now().banner?.actions.close()
					)
				: null,
		]);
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
			bannerLinks(state, shown)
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
				'data-testid': `consent-widget-accordion-item-${row.id}`,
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
				switchButton(row, `consent-widget-switch-${row.id}`, () => {
					const current = now();
					const find = (
						rows: readonly SurfaceRowView[]
					): SurfaceRowView | undefined =>
						rows.find((r) => r.id === row.id) ??
						rows.map((r) => find(r.children)).find(Boolean);
					current.actions.toggle(
						row.id,
						!(find(current.rowViews)?.checked ?? row.checked)
					);
				})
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

	const confirmPanel = function confirmPanel(
		state: SurfaceState
	): HTMLElement | null {
		const { confirm, text } = state;
		if (!confirm) {
			return null;
		}
		const deadline = new Date(confirm.deadline).toISOString();
		return h(
			'output',
			{
				'data-deadline': deadline,
				'data-testid': 'consent-widget-confirm-lift',
				role: 'alert',
			},
			state.confirmText,
			' ',
			h(
				'time',
				{ dateTime: deadline },
				new Date(confirm.deadline).toLocaleTimeString(text.language, {
					hour: '2-digit',
					minute: '2-digit',
				})
			),
			h(
				'button',
				{
					'data-testid': 'consent-widget-confirm-lift-yes',
					onclick: () => dropRejection(controller.confirmLift()),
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
		);
	};

	const renderSettings = function renderSettings(
		state: SurfaceState
	): HTMLElement[] {
		if (!ownSettings || !settingsOpen || !state.envelope) {
			return [];
		}
		const { text } = state;
		const rights = state.rightEntries.map((entry) => {
			const { control, right } = entry;
			return h(
				'span',
				{},
				linkButton(
					state,
					control,
					entry.label,
					`consent-banner-right-link-${control.id}`,
					() => now().actions.pressRight(control.id, host, right)
				),
				entry.exercised ? status(state, control.id) : null,
				entry.exercised
					? h(
							'button',
							{
								'data-testid': `consent-control-lift-${right}`,
								onclick: () => now().actions.lift(control.id, right),
								type: 'button',
							},
							state.liftText
						)
					: null
			);
		});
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
						state.staleNote
							? h(
									'p',
									{ 'data-testid': 'consent-dialog-stale', role: 'status' },
									state.staleNote
								)
							: null,
						h(
							'div',
							{ class: noStyle ? '' : classes.accordion.list },
							...state.rowViews.map((row) => renderRow(state, row))
						),
						footer(state, 'settings', 'consent-widget-footer'),
						linksBox('consent-dialog-links', [...rights, confirmPanel(state)])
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
				'data-testid': 'consent-dialog-overlay',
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

	/** Binds and observes what the live tree renders, once per element. */
	const sync = function sync(): void {
		const live = new Map<Element, string>();
		for (const element of ui.themeRoot.querySelectorAll(
			`[${CONTROL_ATTRIBUTE}],[${SURFACE_ATTRIBUTE}],[${CARRIER_ATTRIBUTE}]`
		)) {
			const control = element.hasAttribute(SURFACE_ATTRIBUTE)
				? 'surface'
				: element.getAttribute(CONTROL_ATTRIBUTE);
			live.set(
				element,
				`${control ?? ''}|${element.getAttribute(CARRIER_ATTRIBUTE) ?? ''}`
			);
		}
		for (const [element, entry] of bindings) {
			if (live.get(element) !== entry.key) {
				entry.stop();
				bindings.delete(element);
			}
		}
		for (const [element, key] of live) {
			if (bindings.has(element)) {
				continue;
			}
			const [control, carrier] = key.split('|');
			const stops = [
				control ? controller.bind(control, element) : undefined,
				carrier ? controller.observe(carrier as CarrierId, element) : undefined,
			];
			bindings.set(element, {
				key,
				stop: () => {
					for (const stop of stops) {
						stop?.();
					}
				},
			});
		}
	};

	const render = function render(): void {
		const state = controller.getState();
		morphChildren(bannerRegion, renderBanner(state));
		morphChildren(linksRegion, renderLinks(state));
		morphChildren(dialogRegion, renderSettings(state));
		sync();
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (!settingsOpen) {
			return;
		}
		// Escape closes settings and records nothing; it never dismisses a banner.
		if (event.key === 'Escape') {
			controller.closeSettings(host);
			return;
		}
		if (event.key !== 'Tab') {
			return;
		}
		const dialog = dialogRegion.querySelector('[role="dialog"]');
		const focusable = [
			...(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
		];
		const [first] = focusable;
		const last = focusable.at(-1);
		const active = activeElement();
		if (!(first && last)) {
			return;
		}
		if (!dialog?.contains(active)) {
			event.preventDefault();
			first.focus();
		} else if (event.shiftKey && active === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && active === last) {
			event.preventDefault();
			first.focus();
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
			for (const entry of bindings.values()) {
				entry.stop();
			}
			bindings.clear();
			controller.dispose();
			ui.releaseScheme();
			ui.host.remove();
		},
		host: ui.host,
		openSettings: () => host.openSettings(),
	};
};
