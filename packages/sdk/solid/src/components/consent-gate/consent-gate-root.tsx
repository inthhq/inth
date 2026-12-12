import styles from '@inth/sdk/ui/styles/components/consent-gate';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as gateSheet from '@inth/sdk/ui/styles/sheets/consent-gate';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import type { Component } from 'solid-js';

import { useTheme } from '../../hooks/use-theme';
import { Box } from '../box';
import type { BoxProps } from '../box';
import { SurfaceStyles } from '../prompt/surface-styles';
import type { SurfaceStyleSheet } from '../prompt/surface-styles';

/** The tokens, the rules for its button, then the placeholder's own. */
const SHEETS: readonly SurfaceStyleSheet[] = [
	tokensSheet,
	buttonSheet,
	gateSheet,
];

/**
 * The box of the consent gate's placeholder, after the stylesheets it
 * needs. It takes the `components.consent-gate.root` part.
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
) => {
	const theme = useTheme();

	return (
		<>
			<SurfaceStyles
				sheets={SHEETS}
				noStyle={props.noStyle ?? theme().noStyle}
			/>
			<Box
				baseClass={styles.placeholder}
				data-testid="consent-gate-placeholder"
				slotKey="consent-gate.root"
				{...props}
			/>
		</>
	);
};
