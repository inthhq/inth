/**
 * The consent prompt as a Banner: the shared surface with the `banner`
 * stylesheet and its class names.
 */
import presentation from '@inth/sdk/ui/styles/components/consent-banner';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as button from '@inth/sdk/ui/styles/sheets/button';
import * as surface from '@inth/sdk/ui/styles/sheets/surface';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens';
import type { Component } from 'solid-js';

import type { PromptSurfaceOptions } from './prompt.model';
import { PromptSurface } from './surface';
import type { SurfaceStyleSheet } from './surface-styles';

/** Tokens, buttons, the shell, then the Banner rules, in cascade order. */
const SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surface,
	bannerSheet,
];

/** @internal */
export const BannerSurface: Component<PromptSurfaceOptions> = (props) => (
	<PromptSurface
		{...props}
		sheets={SHEETS}
		presentation={presentation}
	/>
);
