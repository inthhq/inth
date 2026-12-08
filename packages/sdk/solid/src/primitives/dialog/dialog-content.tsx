import {
	getDialogState,
	isDialogDismissKey,
} from '@inth/sdk/ui/primitives/dialog';
import {
	firstTabbable,
	setupFocusTrap,
	setupScrollLock,
} from '@inth/sdk/ui/utils/dom';
import type { JSX } from '@solidjs/web';
import { createEffect, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { applyRef, callHandler } from '../dom-props';
import { useDialogContext } from './dialog-context';

/** Props for {@link DialogContent}. */
export interface DialogContentProps extends JSX.DialogHtmlAttributes<HTMLDialogElement> {
	/**
	 * Close when the pointer goes down on the dialog element itself, which
	 * is its backdrop area, and not on something inside it. Defaults to
	 * `true`.
	 */
	closeOnOutsideClick?: boolean;
	/**
	 * The element to focus when the dialog opens. Defaults to the first
	 * tabbable element inside the dialog, or the dialog itself when there is
	 * none.
	 */
	initialFocus?: () => HTMLElement | null | undefined;
	/** Keep Tab focus inside the dialog while it is open. Defaults to `true`. */
	trapFocus?: boolean;
	/** Stop the page behind the dialog from scrolling. Defaults to `true`. */
	lockScroll?: boolean;
}

/** The `<dialog>` element, which exists only while the dialog is open. */
const OpenDialogContent: Component<DialogContentProps> = (props) => {
	const dialog = useDialogContext();
	let element: HTMLDialogElement | undefined;

	createEffect(
		() => ({
			lock: props.lockScroll !== false,
			trap: props.trapFocus !== false,
		}),
		({ lock, trap }) => {
			if (!element) {
				return;
			}
			const releaseTrap = trap
				? setupFocusTrap(element, { initialFocus: 'first-tabbable' })
				: undefined;
			const releaseScroll = lock ? setupScrollLock() : undefined;
			(props.initialFocus?.() ?? firstTabbable(element) ?? element).focus();
			return () => {
				releaseTrap?.();
				releaseScroll?.();
			};
		}
	);

	const rest = omit(
		props,
		'children',
		'closeOnOutsideClick',
		'initialFocus',
		'lockScroll',
		'onKeyDown',
		'onMouseDown',
		'ref',
		'trapFocus'
	);

	return (
		// oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- A modal dialog owns Escape and presses on its backdrop area.
		<dialog
			aria-describedby={dialog.descriptionId}
			aria-labelledby={dialog.titleId}
			aria-modal="true"
			data-slot="dialog-content"
			data-state={getDialogState(dialog.open())}
			id={dialog.contentId}
			onKeyDown={(event) => {
				if (isDialogDismissKey(event.key)) {
					event.preventDefault();
					dialog.setOpen(false);
				}
				callHandler(props.onKeyDown, event);
			}}
			onMouseDown={(event) => {
				if (
					props.closeOnOutsideClick !== false &&
					event.target === event.currentTarget
				) {
					dialog.setOpen(false);
				}
				callHandler(props.onMouseDown, event);
			}}
			open
			ref={(node) => {
				element = node;
				// Solid's types leave `tabindex` off `<dialog>`. The dialog is
				// the focus fallback when nothing inside it is tabbable, so it
				// has to be focusable.
				node.setAttribute('tabindex', '-1');
				applyRef(props.ref, node);
			}}
			{...rest}
		>
			{props.children}
		</dialog>
	);
};

/**
 * The dialog itself: a `<dialog>` labelled by `Dialog.Title` and described
 * by `Dialog.Description`. It renders only while the dialog is open. Escape
 * closes it. While open it traps Tab focus and locks page scroll unless
 * `trapFocus` or `lockScroll` is `false`.
 */
export const DialogContent: Component<DialogContentProps> = (props) => {
	const dialog = useDialogContext();

	return (
		<Show when={dialog.open()}>
			<OpenDialogContent {...props} />
		</Show>
	);
};
