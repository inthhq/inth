// Typed here so the UI needs no Node types; bundlers replace the expression.
declare const process: { env: { NODE_ENV?: string } };

const isProduction = (): boolean => {
	try {
		return process.env.NODE_ENV === 'production';
	} catch {
		return false;
	}
};

/** Flags indicating which ignored host options were passed to `PrivacyChoicesLink`. */
export interface PrivacyChoicesLinkIgnoredProps {
	/** Host-supplied children, slot content, or label. */
	children?: boolean;
	/** Host-supplied opt-out link variant. */
	variant?: boolean;
	/** Option name shown in the warning for host label content (defaults to `'children'`). */
	childrenProp?: string;
}

const warned = new Set<string>();

/**
 * Reports, once per prop in development, when a host passes `children` (or
 * `label` / default slot) or `variant` to `PrivacyChoicesLink`. On the
 * policies session the active policy decides the link's label and icon, so
 * both are ignored. Silent in production.
 */
export const warnIgnoredPrivacyChoicesLinkProps =
	function warnIgnoredPrivacyChoicesLinkProps(
		props: PrivacyChoicesLinkIgnoredProps
	): void {
		if (isProduction()) {
			return;
		}
		if (props.children && !warned.has('children')) {
			warned.add('children');
			const name = props.childrenProp ?? 'children';
			console.warn(
				`[inth] PrivacyChoicesLink's \`${name}\` is ignored on the policies session: the active policy decides its label and icon. Change the wording in your project's policy instead.`
			);
		}
		if (props.variant && !warned.has('variant')) {
			warned.add('variant');
			console.warn(
				"[inth] PrivacyChoicesLink's `variant` is ignored on the policies session: the active policy decides its label and icon. Change the policy in your project instead."
			);
		}
	};

/**
 * Clears the one-time warning set between unit tests.
 *
 * @internal
 */
export const resetPrivacyChoicesLinkWarnings =
	function resetPrivacyChoicesLinkWarnings(): void {
		warned.clear();
	};
