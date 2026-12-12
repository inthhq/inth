import * as branding from '@inth/sdk/ui/styles/sheets/branding';
import * as button from '@inth/sdk/ui/styles/sheets/button';
import * as parts from '@inth/sdk/ui/styles/sheets/parts';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens';
import * as widget from '@inth/sdk/ui/styles/sheets/widget';

import type { SurfaceStyleSheet } from './prompt/surface-styles';

/**
 * What the preference widget and the standalone opt-out confirmation
 * render, in cascade order: the tokens, the button rules, the action and
 * legal-link rules, the widget and confirmation rules, then the `branding`
 * sheet for the "Consent by" tag the widget shows.
 *
 * @internal
 */
export const WIDGET_SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	parts,
	widget,
	branding,
];
