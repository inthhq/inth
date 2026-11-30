import type {
	ConsentDialogTriggerPosition,
	ConsentDialogTriggerSize,
	ConsentDialogTriggerVisibility,
} from '@inth/angular/consent-dialog-trigger';
import type { LegalLinks } from '@inth/sdk/engine';

/**
 * The trigger `<inth-consent-dialog>` renders when `showTrigger` is an
 * object: the inputs of `<inth-consent-dialog-trigger>`.
 */
export interface ConsentDialogTriggerOptions {
	defaultPosition?: ConsentDialogTriggerPosition;
	persistPosition?: boolean;
	showWhen?: ConsentDialogTriggerVisibility;
	size?: ConsentDialogTriggerSize;
	label?: string;
	noStyle?: boolean;
	rootClass?: string;
}

/** Which of the provider's legal links the dialog shows. */
export type ConsentDialogLegalLinks = readonly (keyof LegalLinks)[] | null;
