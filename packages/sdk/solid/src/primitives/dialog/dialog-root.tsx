import { createEffect, createUniqueId } from 'solid-js';
import type { ParentComponent } from 'solid-js';

import { createControllable } from '../controllable';
import { DialogContext } from './dialog-context';
import type { DialogContextValue } from './dialog-context';

/** Props for {@link DialogRoot}. */
export interface DialogRootProps {
	/** Whether the dialog shows, when the caller holds the state. */
	open?: boolean;
	/** Whether the dialog shows at first. Defaults to `false`. */
	defaultOpen?: boolean;
	/** Called with the next state when a part opens or closes the dialog. */
	onOpenChange?: (open: boolean) => void;
}

/**
 * Holds a dialog's open state and the ids that tie its title and
 * description to the content. It renders no element of its own. When the
 * dialog closes, focus returns to the element that had it on open.
 *
 * @example
 * ```tsx
 * <Dialog.Root>
 *   <Dialog.Trigger>Privacy settings</Dialog.Trigger>
 *   <Dialog.Portal>
 *     <Dialog.Overlay />
 *     <Dialog.Content>
 *       <Dialog.Title>Privacy settings</Dialog.Title>
 *       <Dialog.Close>Done</Dialog.Close>
 *     </Dialog.Content>
 *   </Dialog.Portal>
 * </Dialog.Root>
 * ```
 */
export const DialogRoot: ParentComponent<DialogRootProps> = (props) => {
	const id = createUniqueId();
	const [open, setOpen] = createControllable({
		defaultValue: () => props.defaultOpen ?? false,
		onChange: (next) => props.onOpenChange?.(next),
		value: () => props.open,
	});
	let restoreFocus: HTMLElement | null = null;
	// Created on the server too, where its callback never runs, so the
	// owners after it get the same hydration ids on both sides.
	createEffect(
		() => open(),
		(isOpen) => {
			if (isOpen) {
				restoreFocus = document.activeElement as HTMLElement | null;
			} else {
				restoreFocus?.focus();
			}
		}
	);
	const context: DialogContextValue = {
		contentId: `inth-dialog-content-${id}`,
		descriptionId: `inth-dialog-description-${id}`,
		open,
		setOpen,
		titleId: `inth-dialog-title-${id}`,
	};

	return <DialogContext value={context}>{props.children}</DialogContext>;
};
