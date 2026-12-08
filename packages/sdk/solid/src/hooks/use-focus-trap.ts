import type { FocusTrapOptions } from '@inth/sdk/ui/utils/dom';

import { createFocusTrap } from '../primitives/create-focus-trap';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/**
 * Keeps Tab focus inside a container while `shouldTrap` is true, and
 * returns focus to where it was when the trap is released or the calling
 * owner is disposed.
 *
 * @param shouldTrap - Whether the trap is on, or an accessor of it.
 * @param container - Returns the element to trap focus in; read after
 * render, so a variable a `ref` assigns works.
 * @param options - Where the trap puts focus when it starts.
 * @example
 * ```tsx
 * let card: HTMLDivElement | undefined;
 * useFocusTrap(() => props.open, () => card);
 * <div ref={(node) => (card = node)} tabindex={-1} />;
 * ```
 */
export const useFocusTrap = function useFocusTrap(
	shouldTrap: MaybeAccessor<boolean>,
	container: () => HTMLElement | null | undefined,
	options?: FocusTrapOptions
): void {
	createFocusTrap(container, () => read(shouldTrap), options);
};
