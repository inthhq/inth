'use client';

/**
 * The consent prompt's Close under a contract-2 session whose envelope
 * offers one (the site's presentation asks for it): the Privacy Choices
 * dialog's ×, in the top corner of the Card, Banner or Drawer. It shows no
 * text; its name is the pack's `control.close`.
 */

import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import type { PanelClose } from '@inth/sdk/ui/utils/envelope-primitives';
import { useMemo } from 'react';

import { CloseIcon } from '~/components/shared/ui/close-icon';
import { useSessionSurface } from '~/context/session-surface-context';

interface PromptCloseButtonProps {
	close: PanelClose;
	noStyle: boolean | undefined;
	onClose: () => void;
}

/** @internal */
export const PromptCloseButton = ({
	close,
	noStyle,
	onClose,
}: PromptCloseButtonProps) => {
	const surface = useSessionSurface();
	const bindRef = surface?.bindRef;
	const { id } = close.control;
	// The same ref on every render, so the control stays bound.
	const ref = useMemo(() => bindRef?.(id), [bindRef, id]);
	return (
		<button
			ref={ref}
			type="button"
			className={noStyle ? undefined : surfaceStyles.close}
			aria-label={close.label.text}
			lang={close.label.lang}
			dir={close.label.dir}
			data-inth-control={id}
			data-testid="consent-banner-close"
			onClick={onClose}
		>
			<CloseIcon />
		</button>
	);
};
