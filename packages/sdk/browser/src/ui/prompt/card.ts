/**
 * The consent prompt as a Card. Only this module carries the
 * `card` stylesheet and class names, so a page that shows another
 * presentation never bundles or adds them.
 *
 * @packageDocumentation
 * @internal
 */

import * as cardSheet from '@inth/sdk-ui/styles/sheets/card';
import * as surfaceSheet from '@inth/sdk-ui/styles/sheets/surface';

import { classes } from '../../generated/ui/card';
import type { PresentationEntry } from '../parts/presentation.model';

/** The shell, then the Card rules, in cascade order. */
export const presentation: PresentationEntry = {
	classes,
	sheets: [surfaceSheet, cardSheet],
};
