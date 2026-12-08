import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useDialogContext } from './dialog-context';

/** Props for {@link DialogDescription}. */
export type DialogDescriptionProps = JSX.HTMLAttributes<HTMLParagraphElement>;

/** A paragraph that `Dialog.Content` is described by. */
export const DialogDescription: Component<DialogDescriptionProps> = (props) => {
	const dialog = useDialogContext();
	const rest = omit(props, 'children');

	return (
		<p
			id={dialog.descriptionId}
			data-slot="dialog-description"
			{...rest}
		>
			{props.children}
		</p>
	);
};
