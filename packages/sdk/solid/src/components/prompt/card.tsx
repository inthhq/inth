/**
 * The consent prompt as a Card: the shared surface with the `card`
 * stylesheet and its class names.
 */
import presentation from '@inth/sdk/ui/styles/components/consent-card';
import * as button from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as surface from '@inth/sdk/ui/styles/sheets/surface';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens';
import type { Component } from 'solid-js';

import type { PromptSurfaceOptions } from './prompt.model';
import { PromptSurface } from './surface';
import type { SurfaceStyleSheet } from './surface-styles';

/** Tokens, buttons, the shell, then the Card rules, in cascade order. */
const SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surface,
	cardSheet,
];

/** @internal */
export const CardSurface: Component<PromptSurfaceOptions> = (props) => (
	<PromptSurface
		{...props}
		sheets={SHEETS}
		presentation={presentation}
	/>
);
