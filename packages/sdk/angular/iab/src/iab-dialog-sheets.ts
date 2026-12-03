import type { SurfaceStyleSheet } from '@inth/angular';
import * as button from '@inth/sdk/ui/styles/sheets/button-deferred';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand-deferred';
import * as iabFirstPaint from '@inth/sdk/ui/styles/sheets/iab-first-paint';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface-deferred';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens-deferred';
import * as widget from '@inth/sdk/ui/styles/sheets/widget-deferred';

/**
 * All rules the expanded IAB preference centre needs: tokens, buttons,
 * surface shell, expand rules, widget controls (switches and preference items)
 * and IAB surface styles.
 */
export const IAB_DIALOG_SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surfaceSheet,
	expandSheet,
	widget,
	iabFirstPaint,
];
