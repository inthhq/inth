/**
 * The stylesheets the options the prompt shows in place need, under either
 * contract: the in-place panel, then the dialog's rows over it, which carry
 * their own switch and category rows. Only the lazily loaded panels import
 * this, so a page loads these rules once Customize opens the options (or a
 * side Drawer shows them from the start).
 */

import * as dialog from '@inth/sdk/ui/styles/sheets/dialog';
import * as expand from '@inth/sdk/ui/styles/sheets/expand';

import type { SurfaceStyleSheet } from '../shared/surface-styles';

export const PANEL_SHEETS: readonly SurfaceStyleSheet[] = [expand, dialog];
