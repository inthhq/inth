import { computed, Directive, inject, input } from '@angular/core';
import {
	ConsentSession,
	ɵSessionBinding as SessionBinding,
} from '@inth/angular';
import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';

/**
 * Level 2 (impl/sdk.md §4.4): binds any element to an envelope control of
 * the session from `provideConsentSession()`. It carries
 * `data-inth-control`, joins the render check and presses the control
 * through the session on click, so a custom part cannot bypass
 * confirmations, signal locks or locked labels. A switch gets its `role`
 * and `aria-checked` from the control's value.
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
		'[attr.aria-checked]': 'isSwitch() ? entry()?.value === true : null',
		'[attr.data-inth-control]': 'control()',
		'[attr.role]': 'isSwitch() ? "switch" : null',
	},
	hostDirectives: [
		{ directive: SessionBinding, inputs: ['inthSessionBind: inthControl'] },
	],
	selector: '[inthControl]',
})
export class Control {
	readonly #session = inject(ConsentSession, { optional: true });

	/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
	readonly control = input.required<string>({ alias: 'inthControl' });
	/** Recorded as the act's source. */
	readonly source = input<SurfaceSource>('custom-ui');

	/** The control as the envelope offers it, or `undefined`. */
	readonly entry = computed(() => this.#session?.control(this.control())());
	/** @internal */
	protected readonly isSwitch = computed(
		() => this.entry()?.value !== undefined
	);

	/**
	 * Presses the control, unless a handler before it called
	 * `preventDefault()`.
	 *
	 * @internal
	 */
	protected press(event: Event): void {
		if (event.defaultPrevented || !this.#session) {
			return;
		}
		void this.#session.press(this.control(), { source: this.source() });
	}
}
