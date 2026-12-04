/**
 * The links a contract-2 envelope requires on every page (impl/sdk.md
 * §4.2), drawn by `ConsentSession` itself rather than by a component, so
 * no banner, dialog or trigger the page mounts or leaves out can remove
 * them. The markup is React's `ConsentRequiredLinks`.
 */
import type { Renderer2 } from '@angular/core';
import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';
import {
	BANNER_OPEN_ATTRIBUTE,
	SESSION_CLASSES,
} from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceControl,
	SurfaceLabel,
	SurfaceText,
} from '@inth/sdk/ui/utils/envelope-surface';
import {
	OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

/** What the region does with the session. @internal */
export interface RequiredLinksHost {
	bind: (control: string, element: Element) => () => void;
	observe: (carrier: CarrierId, element: Element) => () => void;
	openSettings: () => void;
	pressRight: (control: string) => void;
	pressNotice: (control: string) => void;
}

export const REQUIRED_LINKS_TEST_ID = 'consent-persistent-links';

/**
 * Appends a control's label, with `lang` and `dir` when it is in another
 * language than the surface (§5.4), and the CPPA icon for a right that
 * asks for it (§4.6), as React's `ControlLabel` and `OptOutIcon` render.
 * `always` shows the icon on any right link, as a persistent privacy link
 * does in every region.
 *
 * @internal
 */
export const appendControlLabel = function appendControlLabel(
	renderer: Renderer2,
	parent: Element,
	text: SurfaceText,
	control: SurfaceControl,
	resolved?: SurfaceLabel | null,
	always = false
): void {
	// Pack wording only (contract 2): a label the pack did not send renders
	// nothing and is already listed in the controller's errors.
	const own = resolved === undefined ? text.labelOf(control) : resolved;
	if (own && own.lang === text.language) {
		renderer.appendChild(parent, renderer.createText(own.text));
	} else if (own) {
		const span = renderer.createElement('span');
		renderer.setAttribute(span, 'lang', own.lang);
		renderer.setAttribute(span, 'dir', getTextDirection(own.lang));
		renderer.appendChild(span, renderer.createText(own.text));
		renderer.appendChild(parent, span);
	}
	if (
		!(always && control.kind === 'right-link') &&
		control.icon !== OPT_OUT_ICON_KIND
	) {
		return;
	}
	const svg = renderer.createElement('svg', 'svg');
	for (const [name, value] of [
		['aria-hidden', 'true'],
		['focusable', 'false'],
		['class', SESSION_CLASSES.optOutIcon],
		['data-testid', 'consent-opt-out-icon'],
		['viewBox', OPT_OUT_ICON.viewBox],
		['width', String(OPT_OUT_ICON.width)],
		['height', String(OPT_OUT_ICON.height)],
	] as const) {
		renderer.setAttribute(svg, name, value);
	}
	for (const { d, fill } of OPT_OUT_ICON.paths) {
		const path = renderer.createElement('path', 'svg');
		renderer.setAttribute(path, 'd', d);
		renderer.setAttribute(path, 'fill', fill);
		renderer.appendChild(svg, path);
	}
	renderer.appendChild(parent, svg);
};

/** Everything the region shows; equal keys render the same markup. */
const keyOf = (
	state: SurfaceState,
	noStyle: boolean,
	linkClass: string | undefined
): string => {
	const { persistent, text } = state;
	const label = (c: SurfaceControl | undefined) => c && text.labelOf(c);
	return JSON.stringify([
		noStyle,
		linkClass,
		text.dir,
		text.language,
		persistent.label,
		state.bannerOpen,
		state.exercisedText,
		state.noticeHref,
		[
			persistent.settings,
			persistent.noticeAtCollection,
			persistent.signalStatus,
		].map((c) => c && [c.id, c.icon, label(c)]),
		persistent.rights.map((c) => [
			c.id,
			c.icon,
			text.persistentLinkLabelOf(c),
			c.exercised,
		]),
	]);
};

/**
 * Draws the region into `<body>` and redraws it when what it shows
 * changes. On the server it is part of the rendered document; the browser
 * replaces that copy with its own.
 *
 * @internal
 */
export const createRequiredLinks = function createRequiredLinks(
	document: Document,
	renderer: Renderer2,
	host: RequiredLinksHost
): {
	update: (
		state: SurfaceState,
		noStyle: boolean,
		linkClass: string | undefined
	) => void;
	keepInOrder: () => void;
	destroy: () => void;
} {
	let nav: Element | null = null;
	let shown = '';
	let releases: (() => void)[] = [];

	const clear = function clear(): void {
		for (const release of releases) {
			release();
		}
		releases = [];
		if (nav) {
			renderer.removeChild(nav.parentNode, nav);
		}
		nav = null;
	};

	const label = (
		state: SurfaceState,
		parent: Element,
		control: SurfaceControl
	) => appendControlLabel(renderer, parent, state.text, control);

	const link = function link(
		state: SurfaceState,
		parent: Element,
		control: SurfaceControl,
		linkClass: string | undefined,
		options: { carrier?: CarrierId; href?: string; onClick: () => void }
	): void {
		const element = renderer.createElement(
			options.href === undefined ? 'button' : 'a'
		);
		if (options.href === undefined) {
			renderer.setAttribute(element, 'type', 'button');
		} else {
			renderer.setAttribute(element, 'href', options.href);
		}
		if (linkClass) {
			renderer.setAttribute(element, 'class', linkClass);
		}
		if (options.carrier) {
			renderer.setAttribute(element, 'data-inth-carrier', options.carrier);
		}
		renderer.setAttribute(element, 'data-inth-control', control.id);
		renderer.setAttribute(
			element,
			'data-testid',
			`consent-control-${control.id}`
		);
		appendControlLabel(
			renderer,
			element,
			state.text,
			control,
			state.text.persistentLinkLabelOf(control),
			true
		);
		releases.push(renderer.listen(element, 'click', options.onClick));
		renderer.appendChild(parent, element);
		releases.push(host.bind(control.id, element));
		if (options.carrier) {
			releases.push(host.observe(options.carrier, element));
		}
	};

	const draw = function draw(
		state: SurfaceState,
		noStyle: boolean,
		linkClass: string | undefined
	): void {
		const { persistent, text } = state;
		const {
			settings,
			noticeAtCollection: nac,
			signalStatus: signal,
		} = persistent;
		if (!(settings || nac || signal || persistent.rights.length > 0)) {
			return;
		}
		const region = renderer.createElement('nav');
		renderer.setAttribute(region, 'aria-label', persistent.label);
		if (state.bannerOpen) {
			renderer.setAttribute(region, BANNER_OPEN_ATTRIBUTE, '');
		}
		if (!noStyle) {
			renderer.setAttribute(region, 'class', SESSION_CLASSES.persistentLinks);
		}
		renderer.setAttribute(region, 'data-testid', REQUIRED_LINKS_TEST_ID);
		renderer.setAttribute(region, 'dir', text.dir);
		renderer.setAttribute(region, 'lang', text.language);
		// Before the links bind: binding and delivery need them in the page.
		renderer.appendChild(document.body, region);
		nav = region;
		if (settings) {
			link(state, region, settings, linkClass, {
				carrier: 'settingsLink',
				onClick: host.openSettings,
			});
		}
		for (const right of persistent.rights) {
			const span = renderer.createElement('span');
			renderer.appendChild(region, span);
			link(state, span, right, linkClass, {
				onClick: () => host.pressRight(right.id),
			});
			if ((right.exercised?.length ?? 0) > 0) {
				const status = renderer.createElement('output');
				renderer.setAttribute(
					status,
					'data-testid',
					`consent-control-status-${right.id}`
				);
				renderer.appendChild(
					status,
					renderer.createText(` ${state.exercisedText}`)
				);
				renderer.appendChild(span, status);
			}
		}
		if (nac) {
			link(state, region, nac, linkClass, {
				carrier: 'noticeAtCollection',
				href: state.noticeHref,
				onClick: () => host.pressNotice(nac.id),
			});
		}
		if (signal) {
			const output = renderer.createElement('output');
			renderer.setAttribute(output, 'data-inth-control', signal.id);
			renderer.setAttribute(
				output,
				'data-testid',
				'consent-control-signal-status'
			);
			label(state, output, signal);
			renderer.appendChild(region, output);
			releases.push(host.bind(signal.id, output));
		}
	};

	// The server's copy, which hydration leaves alone.
	for (const stale of document.querySelectorAll(
		`[data-testid="${REQUIRED_LINKS_TEST_ID}"]`
	)) {
		renderer.removeChild(stale.parentNode, stale);
	}

	return {
		destroy() {
			clear();
			shown = '';
		},
		// In React's reading order: the surfaces portalled into `<body>`, the
		// links, then the floating trigger.
		keepInOrder() {
			if (!nav || nav.contains(document.activeElement)) {
				return;
			}
			const trigger =
				[...document.body.children].find(
					(child) =>
						child !== nav &&
						(child.matches('[data-inth-trigger]') ||
							child.querySelector('[data-inth-trigger]') !== null)
				) ?? null;
			if (nav.nextElementSibling !== trigger) {
				renderer.insertBefore(document.body, nav, trigger);
			}
		},

		update(state, noStyle, linkClass) {
			const key = keyOf(state, noStyle, linkClass);
			if (key === shown) {
				return;
			}
			shown = key;
			clear();
			draw(state, noStyle, linkClass);
		},
	};
};
