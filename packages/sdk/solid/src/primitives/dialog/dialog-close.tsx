import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import { getDialogState } from '@inth/sdk/ui/primitives/dialog';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { callHandler } from '../dom-props';
import { useDialogContext } from './dialog-context';

/** Props for {@link DialogClose}. */
export interface DialogCloseProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'disabled'
> {
	/** Stops the button from closing the dialog. */
	disabled?: boolean;
}

/** A button that closes the dialog. */
export const DialogClose: Component<DialogCloseProps> = (props) => {
	const dialog = useDialogContext();
	const rest = omit(props, 'children', 'disabled', 'onClick');

	return (
		<button
			data-disabled={getDataDisabled(props.disabled)}
			data-slot="dialog-close"
			data-state={getDialogState(dialog.open())}
			disabled={props.disabled}
			onClick={(event) => {
				if (!props.disabled) {
					dialog.setOpen(false);
				}
				callHandler(props.onClick, event);
			}}
			type="button"
			{...rest}
		>
			{props.children}
		</button>
	);
};
