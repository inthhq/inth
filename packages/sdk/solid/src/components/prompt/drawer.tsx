/**
 * The consent prompt as a Drawer: the shared surface with the `drawer`
 * stylesheet and its class names.
 */
import presentation from '@inth/sdk/ui/styles/components/consent-drawer';
import * as button from '@inth/sdk/ui/styles/sheets/button';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as surface from '@inth/sdk/ui/styles/sheets/surface';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens';
import type { Component } from 'solid-js';

import type { PromptSurfaceOptions } from './prompt.model';
import { PromptSurface } from './surface';
import type { SurfaceStyleSheet } from './surface-styles';

/** Tokens, buttons, the shell, then the Drawer rules, in cascade order. */
const SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surface,
	drawerSheet,
];

/** @internal */
export const DrawerSurface: Component<PromptSurfaceOptions> = (props) => (
	<PromptSurface
		{...props}
		sheets={SHEETS}
		presentation={presentation}
	/>
);
