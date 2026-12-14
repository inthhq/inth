/** Choose artwork only after the policy has selected the link's action. */
export const showsOptOutIcon = (
	required: boolean,
	appearance?: { readonly footerIcon?: 'ca-privacy-options' | 'choicemark' }
): boolean => required || appearance?.footerIcon === 'ca-privacy-options';

/** A disclosure or signal status alone has no preference to open. */
export const hasPrivacyChoices = (
	controls: readonly {
		readonly kind: string;
		readonly layer: string;
		readonly rights?: readonly string[];
	}[]
): boolean =>
	controls.some(
		(control) =>
			(control.kind === 'right-link' && (control.rights?.length ?? 0) > 0) ||
			control.kind === 'purpose-switch' ||
			control.kind === 'objection-switch' ||
			control.kind === 'accept-all' ||
			control.kind === 'reject-all' ||
			(control.layer === 'settings' && control.kind.endsWith('-switch'))
	);
