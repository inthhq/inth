'use client';

/**
 * The consent prompt as a Pill. Only this module imports the
 * `pill` stylesheet, so a page that shows another container never
 * downloads or inlines it.
 */

import presentation from '@inth/sdk/ui/styles/components/consent-pill';
import * as button from '@inth/sdk/ui/styles/sheets/button';
import * as pillSheet from '@inth/sdk/ui/styles/sheets/pill';
import * as surface from '@inth/sdk/ui/styles/sheets/surface';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens';

import type { SurfaceStyleSheet } from '../shared/surface-styles';
import { PromptSurface } from './prompt-surface';
import type { PromptSurfaceOptions } from './prompt-surface';

/** Tokens, buttons, the shell, then the Pill rules, in cascade order. */
export const PILL_SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surface,
	pillSheet,
];

/** @internal */
export const PillSurface = (props: PromptSurfaceOptions) => (
	<PromptSurface
		{...props}
		sheets={PILL_SHEETS}
		presentation={presentation}
	/>
);
