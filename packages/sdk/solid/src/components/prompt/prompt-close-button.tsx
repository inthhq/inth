import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import type { PanelClose } from '@inth/sdk/ui/utils/envelope-primitives';
import type { Component } from 'solid-js';

import { useSessionRefs } from '../../session/element-refs';
import { CloseIcon } from '../icons/close-icon';

/** Props for {@link PromptCloseButton}. */
export interface PromptCloseButtonProps {
	close: PanelClose;
	noStyle: boolean | undefined;
	onClose: () => void;
}

/**
 * The consent prompt's Close, when the session's envelope offers one (the
 * site's presentation asks for it): an × in the top corner of the Card,
 * Banner or Drawer. It shows no text; its name is the pack's
 * `control.close`. It renders the `<button>` alone, so the Banner's row
 * and the header place it as their own child.
 *
 * @internal
 */
export const PromptCloseButton: Component<PromptCloseButtonProps> = (props) => {
	const refs = useSessionRefs();
	const bindControl = refs.bind(() => props.close.control.id);

	return (
		<button
			ref={bindControl}
			type="button"
			class={props.noStyle ? undefined : surfaceStyles.close}
			aria-label={props.close.label.text}
			lang={props.close.label.lang}
			dir={props.close.label.dir}
			data-inth-control={props.close.control.id}
			data-testid="consent-banner-close"
			onClick={() => props.onClose()}
		>
			<CloseIcon />
		</button>
	);
};
