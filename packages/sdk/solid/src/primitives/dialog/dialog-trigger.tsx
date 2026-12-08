import { getDialogState } from '@inth/sdk/ui/primitives/dialog';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean, callHandler } from '../dom-props';
import { useDialogContext } from './dialog-context';

/** Props for {@link DialogTrigger}. */
export type DialogTriggerProps = JSX.ButtonHTMLAttributes<HTMLButtonElement>;

/** A button that opens the dialog. */
export const DialogTrigger: Component<DialogTriggerProps> = (props) => {
	const dialog = useDialogContext();
	const rest = omit(props, 'children', 'onClick');

	return (
		<button
			aria-expanded={ariaBoolean(dialog.open())}
			data-slot="dialog-trigger"
			data-state={getDialogState(dialog.open())}
			onClick={(event) => {
				dialog.setOpen(true);
				callHandler(props.onClick, event);
			}}
			type="button"
			{...rest}
		>
			{props.children}
		</button>
	);
};
