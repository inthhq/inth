import { getDialogState } from '@inth/sdk/ui/primitives/dialog';
import type { JSX } from '@solidjs/web';
import { omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { callHandler } from '../dom-props';
import { useDialogContext } from './dialog-context';

/** Props for {@link DialogOverlay}. */
export type DialogOverlayProps = JSX.ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * The backdrop behind an open dialog. It is a button outside the Tab order
 * that closes the dialog on click, and renders only while the dialog is
 * open.
 */
export const DialogOverlay: Component<DialogOverlayProps> = (props) => {
	const dialog = useDialogContext();
	const rest = omit(props, 'children', 'onClick');

	return (
		<Show when={dialog.open()}>
			<button
				aria-label="Dismiss dialog"
				data-slot="dialog-overlay"
				data-state={getDialogState(dialog.open())}
				onClick={(event) => {
					dialog.setOpen(false);
					callHandler(props.onClick, event);
				}}
				tabindex={-1}
				type="button"
				{...rest}
			>
				{props.children}
			</button>
		</Show>
	);
};
