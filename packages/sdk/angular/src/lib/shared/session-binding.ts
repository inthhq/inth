/**
 * The DOM side of the Angular session wrapper: the host adapter the shared
 * controller reaches the page through, and the directive that binds an
 * element for the render check and delivers the notice it carries.
 * Everything else is the shared controller's.
 */
import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	Directive,
	effect,
	ElementRef,
	inject,
	InjectionToken,
	input,
	NgZone,
	PLATFORM_ID,
	Renderer2,
} from '@angular/core';
import type { Signal } from '@angular/core';
import { createDomAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import type { SurfaceAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import type {
	CarrierId,
	SurfaceControl,
	SurfaceLabel,
	SurfaceText,
} from '@inth/sdk/ui/utils/envelope-surface';

import { appendControlLabel } from './required-links';

const noop = () => undefined;

/**
 * The controller's host adapter for Angular, made in an injection context.
 * Observers, frames and timers run outside the zone and call back into it,
 * so a zone app does not check the page on every frame. The viewport is
 * read only after the first render, so the client's first paint matches
 * the server's (§4.3). On the server nothing is observed.
 *
 * @internal
 */
export const angularSurfaceAdapter =
	function angularSurfaceAdapter(): SurfaceAdapter {
		const zone = inject(NgZone);
		const dom = createDomAdapter();
		const schedule: SurfaceAdapter['schedule'] = (run, ms) =>
			zone.runOutsideAngular(() => dom.schedule(() => zone.run(run), ms));
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return {
				observeRendered: () => noop,
				observeVisible: () => noop,
				schedule,
				viewportWidth: () => undefined,
				watchViewport: () => noop,
			};
		}
		let painted = false;
		const waiting = new Set<(width: number) => void>();
		afterNextRender(() => {
			painted = true;
			for (const listener of waiting) {
				listener(window.innerWidth);
			}
			waiting.clear();
		});
		return {
			narrow: dom.narrow,
			observeRendered: (element, visible) =>
				zone.runOutsideAngular(() =>
					(dom.observeRendered ?? dom.observeVisible)(element, () =>
						zone.run(visible)
					)
				),
			observeVisible: (element, visible) =>
				zone.runOutsideAngular(() =>
					dom.observeVisible(element, () => zone.run(visible))
				),
			schedule,
			viewportWidth: () => (painted ? window.innerWidth : undefined),
			watchViewport(listener) {
				const inZone = (width: number) => zone.run(() => listener(width));
				if (!painted) {
					waiting.add(inZone);
				}
				const stop = zone.runOutsideAngular(() => dom.watchViewport(inZone));
				return () => {
					waiting.delete(inZone);
					stop();
				};
			},
		};
	};

/** What the binding directive needs from `ConsentSession`. @internal */
export interface SessionBinder {
	bind: (control: string, element: Element) => () => void;
	observe: (
		carrier: CarrierId,
		element: Element,
		options?: { code?: boolean }
	) => () => void;
	readonly surfaceText: Signal<SurfaceText>;
}

/** `ConsentSession`, under `provideConsentSession()`. @internal */
export const SESSION_BINDER = new InjectionToken<SessionBinder>(
	'INTH_SESSION_BINDER'
);

/**
 * Binds the host to an envelope control for the render check
 * (`[inthSessionBind]`, `surface` for a surface root), delivers what the
 * carrier `[inthSessionCarrier]` names once the host is visible for a
 * frame (§4.6), and fills the host with a control's label
 * (`[inthSessionLabel]`), as React's `ControlLabel` and `OptOutIcon`
 * render it. It does nothing without a session, so contract-1 surfaces
 * render as before.
 *
 * @internal
 */
@Directive({
	selector: '[inthSessionBind],[inthSessionCarrier],[inthSessionLabel]',
})
export class SessionBinding {
	readonly #session = inject(SESSION_BINDER, { optional: true });

	/** The envelope control id, or `surface` for a surface root. */
	readonly control = input<string | undefined>(undefined, {
		alias: 'inthSessionBind',
	});
	/** The notice carrier the host is, such as `firstLayer`. */
	readonly carrier = input<CarrierId | undefined>(undefined, {
		alias: 'inthSessionCarrier',
	});
	/** The carrier shows text code put in place of the pack's: it delivers nothing. */
	readonly code = input(false, { alias: 'inthSessionCode' });
	/** The control whose label the host shows; the host's own content is replaced. */
	readonly label = input<SurfaceControl | undefined>(undefined, {
		alias: 'inthSessionLabel',
	});
	/** The label to show in place of the control's own, such as a persistent link's. */
	readonly labelText = input<SurfaceLabel | null | undefined>(undefined, {
		alias: 'inthSessionLabelText',
	});

	constructor() {
		const session = this.#session;
		if (!session) {
			return;
		}
		const element = inject<ElementRef<Element>>(ElementRef).nativeElement;
		effect((onCleanup) => {
			const control = this.control();
			if (control) {
				onCleanup(session.bind(control, element));
			}
		});
		effect((onCleanup) => {
			const carrier = this.carrier();
			if (carrier) {
				onCleanup(session.observe(carrier, element, { code: this.code() }));
			}
		});
		const renderer = inject(Renderer2);
		effect(() => {
			const control = this.label();
			if (!control) {
				return;
			}
			for (const child of [...element.childNodes]) {
				renderer.removeChild(element, child);
			}
			appendControlLabel(
				renderer,
				element,
				session.surfaceText(),
				control,
				this.labelText()
			);
		});
	}
}
