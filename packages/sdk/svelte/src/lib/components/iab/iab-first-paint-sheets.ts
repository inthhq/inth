import * as expand from '@inth/sdk/ui/styles/sheets/expand-deferred';
import * as iabFirstPaint from '@inth/sdk/ui/styles/sheets/iab-first-paint';

import type { SurfaceStyleSheet } from '../../surface-styles';
import { presentationSheets } from '../prompt/prompt-sheets.model';

/** Container types an IAB folding surface can take (`pill` falls back to `banner`). */
export type IABContainerType = 'banner' | 'card' | 'drawer';

/**
 * What the IAB folding banner renders on first paint: the shared prompt
 * container sheets (`tokens`, `button`, `surface`, and its one container),
 * the in-place expansion rules (`expand`), and the IAB surface rules
 * (`iab-first-paint`).
 */
export const iabFirstPaintSheets = function iabFirstPaintSheets(
	type: IABContainerType
): readonly SurfaceStyleSheet[] {
	return [...presentationSheets(type), expand, iabFirstPaint];
};
