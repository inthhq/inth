/**
 * The consent prompt as a Banner. Only this module carries the
 * `bar` stylesheet and class names, so a page that shows another
 * presentation never bundles or adds them.
 *
 * @packageDocumentation
 * @internal
 */

import * as barSheet from '@inth/sdk-ui/styles/sheets/banner';
import * as surfaceSheet from '@inth/sdk-ui/styles/sheets/surface';

import { classes } from '../../generated/ui/banner';
import type { PresentationEntry } from '../parts/presentation.model';

/** The shell, then the Banner rules, in cascade order. */
export const presentation: PresentationEntry = {
	classes,
	sheets: [surfaceSheet, barSheet],
};
