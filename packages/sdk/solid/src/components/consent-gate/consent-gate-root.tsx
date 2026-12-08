import styles from '@inth/sdk/ui/styles/components/consent-gate';
import type { Component } from 'solid-js';

import { Box } from '../box';
import type { BoxProps } from '../box';

/**
 * The box of the consent gate's placeholder. It takes the
 * `components.consent-gate.root` part.
 *
 * @example
 * ```tsx
 * <ConsentGate.Root>
 *   <ConsentGate.Title category="marketing" />
 *   <ConsentGate.Button category="marketing" />
 * </ConsentGate.Root>
 * ```
 */
export const ConsentGateRoot: Component<Omit<BoxProps, 'slotKey'>> = (
	props
) => (
	<Box
		baseClass={styles.placeholder}
		data-testid="consent-gate-placeholder"
		slotKey="consent-gate.root"
		{...props}
	/>
);
