import { setupFocusTrap } from '@inth/sdk/ui/utils/dom';
import type { FocusTrapOptions } from '@inth/sdk/ui/utils/dom';
import { createEffect } from 'solid-js';
import type { Accessor } from 'solid-js';

/**
 * Keeps Tab focus inside an element while `active` is true. Releasing the
 * trap, or disposing the calling owner, returns focus to where it was.
 *
 * @param element - The element to trap focus in, read after render.
 * @param active - Whether the trap is on.
 * @param options - Where focus starts.
 */
export const createFocusTrap = function createFocusTrap(
	element: () => HTMLElement | null | undefined,
	active: Accessor<boolean>,
	options: FocusTrapOptions = {}
): void {
	createEffect(
		() => active(),
		(isActive) => {
			const container = element();
			if (!(isActive && container)) {
				return;
			}
			return setupFocusTrap(container, options);
		}
	);
};
