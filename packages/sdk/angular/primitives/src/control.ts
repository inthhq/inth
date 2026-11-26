import {
	afterEveryRender,
	computed,
	Directive,
	ElementRef,
	inject,
	input,
	isDevMode,
	Renderer2,
} from '@angular/core';
import {
	ConsentSession,
	ɵappendControlLabel as appendControlLabel,
	ɵSessionBinding as SessionBinding,
} from '@inth/angular';
import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';

const SWITCH_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
	'consent-step',
	'objection-switch',
]);

const reported = new Set<string>();

/**
 * Level 2 (impl/sdk.md §4.4): binds any element to an envelope control of
 * the session from `provideConsentSession()`. It carries
 * `data-inth-control`, joins the render check and presses the control
 * through the session on click, so a custom part cannot bypass
 * confirmations, signal locks or locked labels. Its role and state come
 * from the control's kind: a switch is a `switch` whose `aria-checked`
 * follows the session and the stock draft. A locked control, or one whose
 * pack wording is locked, shows the pack's text; projected content,
 * `aria-label` and `aria-labelledby` cannot replace it.
 *
 * @example
 * ```html
 * <button type="button" inthControl="reject-all" class="my-button">Reject</button>
 * ```
 */
@Directive({
	exportAs: 'inthControl',
	host: {
		'(click)': 'press($event)',
		'[attr.aria-checked]': 'isSwitch() ? bound()?.checked === true : null',
		'[attr.data-inth-control]': 'control()',
		'[attr.disabled]': 'entry()?.disabled === true ? "" : null',
		'[attr.role]': 'isSwitch() ? "switch" : null',
	},
	hostDirectives: [
		{ directive: SessionBinding, inputs: ['inthSessionBind: inthControl'] },
	],
	selector: '[inthControl]',
})
export class Control {
	readonly #session = inject(ConsentSession, { optional: true });
	readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
	readonly #renderer = inject(Renderer2);
	/** The text the host shows for a locked control, once replaced. */
	#locked: string | null = null;

	/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
	readonly control = input.required<string>({ alias: 'inthControl' });
	/** Recorded as the act's source. Defaults to `custom-ui`. */
	readonly source = input<SurfaceSource>('custom-ui');

	/** The control with its text and checked state, or `undefined`. */
	readonly bound = computed(() => this.#session?.control(this.control())());
	/** The control as the envelope offers it, or `undefined`. */
	readonly entry = computed(() => this.bound()?.control);
	/** @internal */
	protected readonly isSwitch = computed(() => {
		const entry = this.entry();
		return entry !== undefined && SWITCH_KINDS.has(entry.kind);
	});

	constructor() {
		afterEveryRender({ write: () => this.#keepLockedText() });
	}

	/**
	 * Presses the control, unless a handler before it called
	 * `preventDefault()`.
	 *
	 * @internal
	 */
	protected press(event: Event): void {
		if (!event.defaultPrevented) {
			this.bound()?.press({ source: this.source() });
		}
	}

	/** A locked control's text and accessible name are the pack's (§4.2). */
	#keepLockedText(): void {
		const bound = this.bound();
		const text = this.#session?.state().text;
		if (!(bound && text && (bound.control.locked || bound.label?.locked))) {
			return;
		}
		const host = this.#host;
		for (const name of ['aria-label', 'aria-labelledby']) {
			if (host.hasAttribute(name)) {
				this.#refuse(bound.control.id, 'accessible name');
				this.#renderer.removeAttribute(host, name);
			}
		}
		const key = JSON.stringify([bound.label, bound.control.icon]);
		if (this.#locked === key) {
			return;
		}
		if (this.#locked === null && host.childNodes.length > 0) {
			this.#refuse(bound.control.id, 'text');
		}
		for (const child of [...host.childNodes]) {
			this.#renderer.removeChild(host, child);
		}
		appendControlLabel(this.#renderer, host, text, bound.control);
		this.#locked = key;
	}

	#refuse(control: string, what: string): void {
		const key = `${control}:${what}`;
		if (isDevMode() && !reported.has(key)) {
			reported.add(key);
			console.error(
				`@inth/angular: ${control} is locked; its ${what} comes from the pack and the override is ignored.`
			);
		}
	}
}
