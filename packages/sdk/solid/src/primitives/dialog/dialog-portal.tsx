import { isServer, Portal } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ParentComponent } from 'solid-js';

/** Props for {@link DialogPortal}. */
export interface DialogPortalProps {
	/** Where the children are appended. Defaults to `document.body`. */
	mount?: Element | ShadowRoot;
}

/**
 * Renders its children at the end of `document.body`, outside the
 * surrounding layout, with no wrapper element. It renders nothing on the
 * server.
 */
export const DialogPortal: ParentComponent<DialogPortalProps> = (props) => (
	<Show when={!isServer}>
		<Portal mount={props.mount}>{props.children}</Portal>
	</Show>
);
