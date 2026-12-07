/**
 * Container layout types for the consent prompt (Card, Banner, or Drawer).
 *
 * @internal
 */

import type { ResolvedConsentPresentation } from '@inth/sdk/engine';

/** The prompt's layouts, desktop and phone. */
export type PromptLayouts = NonNullable<
	ResolvedConsentPresentation['container']
>;

/** The container whose sheet a page loads: Card, Banner or Drawer. */
export type PromptContainerType = 'card' | 'banner' | 'pill' | 'drawer';

/** The sheet for the prompt's layouts: the desktop type decides. */
export const containerTypeOf = function containerTypeOf(
	layouts: PromptLayouts
): PromptContainerType {
	return layouts.desktop.type;
};
