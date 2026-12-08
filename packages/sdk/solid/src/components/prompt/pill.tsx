/**
 * The consent prompt as a Pill: the shared surface with the `pill`
 * stylesheet and its class names.
 */
import presentation from '@inth/sdk/ui/styles/components/consent-pill';
import * as button from '@inth/sdk/ui/styles/sheets/button';
import * as pillSheet from '@inth/sdk/ui/styles/sheets/pill';
import * as surface from '@inth/sdk/ui/styles/sheets/surface';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens';
import type { Component } from 'solid-js';

import type { PromptSurfaceOptions } from './prompt.model';
import { PromptSurface } from './surface';
import type { SurfaceStyleSheet } from './surface-styles';

/** Tokens, buttons, the shell, then the Pill rules, in cascade order. */
const SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surface,
	pillSheet,
];

/** @internal */
export const PillSurface: Component<PromptSurfaceOptions> = (props) => (
	<PromptSurface
		{...props}
		sheets={SHEETS}
		presentation={presentation}
	/>
);
