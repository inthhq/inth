/**
 * The consent prompt as a Drawer. Only this module carries the
 * `drawer` stylesheet and class names, so a page that shows another
 * presentation never bundles or adds them.
 *
 * @packageDocumentation
 * @internal
 */

import * as drawerSheet from '@inth/sdk-ui/styles/sheets/drawer';
import * as surfaceSheet from '@inth/sdk-ui/styles/sheets/surface';

import { classes } from '../../generated/ui/drawer';
import type { PresentationEntry } from '../parts/presentation.model';

/** The shell, then the Drawer rules, in cascade order. */
export const presentation: PresentationEntry = {
	classes,
	sheets: [surfaceSheet, drawerSheet],
};
