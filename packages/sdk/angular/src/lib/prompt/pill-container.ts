/**
 * The consent prompt as a Pill. Only this module names the `pill`
 * stylesheet, so a page that shows another container never downloads it.
 *
 * @packageDocumentation
 */

import styles from '@inth/sdk/ui/styles/components/consent-pill';
import * as button from '@inth/sdk/ui/styles/sheets/button-deferred';
import * as pillSheet from '@inth/sdk/ui/styles/sheets/pill-deferred';
import * as surface from '@inth/sdk/ui/styles/sheets/surface-deferred';
import * as tokens from '@inth/sdk/ui/styles/sheets/tokens-deferred';

import type { ContainerModule } from './prompt-loaders';

/** Tokens, buttons, the shell, then the Pill rules, in cascade order. */
export const PILL_CONTAINER: ContainerModule = {
	sheets: [tokens, button, surface, pillSheet],
	styles,
};
