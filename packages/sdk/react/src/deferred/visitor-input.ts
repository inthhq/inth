/**
 * Whether the visitor has pressed, clicked or typed on the page yet. The
 * deferred shell starts watching before it schedules the engine, so the
 * input that wakes the engine counts; the engine host reads it once loaded.
 *
 * @packageDocumentation
 * @internal
 */

let acted = false;
let watching = false;
const INPUT_EVENTS = ['pointerdown', 'keydown', 'click'] as const;

/**
 * Listen, in the capture phase so it runs before React's own handlers, for
 * the visitor's first input. Until then no surface change is the visitor's
 * doing. Safe to call more than once.
 *
 * @internal
 */
export const watchForInput = function watchForInput(): void {
	if (watching || typeof window === 'undefined') {
		return;
	}
	watching = true;
	const mark = () => {
		acted = true;
		for (const type of INPUT_EVENTS) {
			window.removeEventListener(type, mark, true);
		}
	};
	for (const type of INPUT_EVENTS) {
		window.addEventListener(type, mark, { capture: true, passive: true });
	}
};

/**
 * Whether the visitor has pressed, clicked or typed since
 * {@link watchForInput} started.
 *
 * @internal
 */
export const visitorHasActed = (): boolean => acted;
