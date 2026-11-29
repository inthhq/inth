/**
 * The consent prompt as a Pill. Only this module carries the
 * `pill` stylesheet and class names, so a page that shows another
 * presentation never bundles or adds them.
 *
 * @packageDocumentation
 * @internal
 */

import * as pillSheet from '@inth/sdk-ui/styles/sheets/pill';
import * as surfaceSheet from '@inth/sdk-ui/styles/sheets/surface';

import { classes } from '../../generated/ui/pill';
import type { PresentationEntry } from '../parts/presentation.model';

/** The shell, then the Pill rules, in cascade order. */
export const presentation: PresentationEntry = {
	classes,
	sheets: [surfaceSheet, pillSheet],
};
