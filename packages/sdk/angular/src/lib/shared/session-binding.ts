/**
 * The DOM side of the Angular session wrapper: binding elements for the
 * render check, delivery on visibility and the viewport width. Everything
 * else is the shared controller's.
 */
import {
	computed,
	Directive,
	effect,
	ElementRef,
	inject,
	InjectionToken,
	input,
} from '@angular/core';

/** What the binding directive needs from `ConsentSession`. @internal */
export interface SessionBinder {
	bind: (control: string, element: Element) => () => void;
	observe: (element: Element, targets: readonly string[]) => () => void;
}

/** `ConsentSession`, under `provideConsentSession()`. @internal */
export const SESSION_BINDER = new InjectionToken<SessionBinder>(
	'INTH_SESSION_BINDER'
);

/**
 * Follows the viewport width, which picks a responsive envelope's
 * container (§4.3).
 *
 * @returns Stops following.
 * @internal
 */
export const followViewportWidth = function followViewportWidth(
	onWidth: (width: number) => void
): () => void {
	const resize = () => onWidth(window.innerWidth);
	window.addEventListener('resize', resize);
	return () => window.removeEventListener('resize', resize);
};

/**
 * Binds the host to an envelope control for the render check
 * (`[inthSessionBind]`) and marks notices delivered once the host is
 * visible (`[inthSessionDeliver]`), under `provideConsentSession()`. It
 * does nothing without a session, so contract-1 surfaces render as before.
 *
 * @internal
 */
@Directive({ selector: '[inthSessionBind],[inthSessionDeliver]' })
export class SessionBinding {
	readonly #session = inject(SESSION_BINDER, { optional: true });

	/** The envelope control id, or `surface` for a surface root. */
	readonly control = input<string | undefined>(undefined, {
		alias: 'inthSessionBind',
	});
	/** Notice ids and routes the host delivers once visible. */
	readonly deliver = input<readonly string[]>([], {
		alias: 'inthSessionDeliver',
	});

	// A new state recomputes the targets; the observer restarts only when they change.
	readonly #targets = computed(() => this.deliver(), {
		equal: (a, b) => a.join('\n') === b.join('\n'),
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
			const targets = this.#targets();
			if (targets.length > 0) {
				onCleanup(session.observe(element, targets));
			}
		});
	}
}
