import type { LegalLinks } from '@inth/sdk/engine';
import type { ConsentDialogTriggerVisibility } from '@inth/sdk/schema/config';

/** Props for the trigger `ConsentDialog` renders when `showTrigger` is set. */
export interface ConsentDialogTriggerProps {
	defaultPosition?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
	persistPosition?: boolean;
	showWhen?: ConsentDialogTriggerVisibility;
	size?: 'sm' | 'md' | 'lg';
	/** @deprecated Ignored: label comes from the policy wording. */
	ariaLabel?: string;
	noStyle?: boolean;
	class?: string;
}

export interface ConsentDialogProps {
	/**
	 * Control whether the dialog is open. Left unset, the consent manager
	 * opens and closes it.
	 */
	open?: boolean;
	noStyle?: boolean;
	/**
	 * Skip the enter and exit animations. Defaults to the provider's
	 * `disableAnimation`, which follows `prefers-reduced-motion`.
	 */
	disableAnimation?: boolean;
	legalLinks?: (keyof LegalLinks)[] | null;
	showTrigger?: boolean | ConsentDialogTriggerProps;
}
