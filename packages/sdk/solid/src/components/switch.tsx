import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { SwitchRoot } from '../primitives/switch/switch-root';
import type { SwitchRootProps } from '../primitives/switch/switch-root';

/** Props for {@link ConsentSwitch}. */
export interface ConsentSwitchProps extends SwitchRootProps {
	/** Marks a switch whose group is partly on, as `data-indeterminate`. */
	indeterminate?: boolean;
	/**
	 * The switch's `data-testid`. Defaults to `consent-switch`; `null`
	 * renders none.
	 */
	testId?: string | null;
}

/**
 * The stock on/off switch, for a custom consent UI. Its three elements
 * take the `components.switch` parts `root`, `track` and `thumb`.
 *
 * @example
 * ```tsx
 * <ConsentSwitch
 *   aria-label="Analytics"
 *   checked={analytics()}
 *   onCheckedChange={setAnalytics}
 * />
 * ```
 */
export const ConsentSwitch: Component<ConsentSwitchProps> = (props) => {
	const rest = omit(props, 'indeterminate', 'testId');

	return (
		<SwitchRoot
			data-indeterminate={props.indeterminate ? 'true' : undefined}
			data-testid={
				props.testId === undefined
					? 'consent-switch'
					: (props.testId ?? undefined)
			}
			{...rest}
		/>
	);
};
