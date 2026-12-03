import type { SurfaceStyleSheet } from '@inth/angular';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner-deferred';
import * as button from '@inth/sdk/ui/styles/sheets/button-deferred';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card-deferred';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer-deferred';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand-deferred';
import * as iabFirstPaint from '@inth/sdk/ui/styles/sheets/iab-first-paint';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface-deferred';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens-deferred';

/** Container-specific first-paint sheets for the folding IAB banner. @internal */
export const IAB_CONTAINER_SHEETS = {
	banner: [
		tokens,
		button,
		surfaceSheet,
		bannerSheet,
		expandSheet,
		iabFirstPaint,
	],
	card: [tokens, button, surfaceSheet, cardSheet, expandSheet, iabFirstPaint],
	drawer: [
		tokens,
		button,
		surfaceSheet,
		drawerSheet,
		expandSheet,
		iabFirstPaint,
	],
} as const satisfies Record<
	'banner' | 'card' | 'drawer',
	readonly SurfaceStyleSheet[]
>;

/**
 * What the folding IAB banner renders first: tokens, buttons, shared prompt
 * container shell, expand transition and IAB surface rules.
 */
export const IAB_FIRST_PAINT_SHEETS: readonly SurfaceStyleSheet[] = [
	tokens,
	button,
	surfaceSheet,
	cardSheet,
	bannerSheet,
	drawerSheet,
	expandSheet,
	iabFirstPaint,
];
