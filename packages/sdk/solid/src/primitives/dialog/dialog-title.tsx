import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useDialogContext } from './dialog-context';

/** Props for {@link DialogTitle}. */
export type DialogTitleProps = JSX.HTMLAttributes<HTMLHeadingElement>;

/** The dialog's `h2`. `Dialog.Content` is labelled by it. */
export const DialogTitle: Component<DialogTitleProps> = (props) => {
	const dialog = useDialogContext();
	const rest = omit(props, 'children');

	return (
		<h2
			id={dialog.titleId}
			data-slot="dialog-title"
			{...rest}
		>
			{props.children}
		</h2>
	);
};
