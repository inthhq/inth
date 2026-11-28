'use client';

/**
 * `@inth/react/consent-dialog`: the deferred `ConsentDialog`, which Astro's
 * dialog island mounts; React apps draw settings in the banner. Its implementation and styles
 * load when the dialog first opens, or earlier when something preloads it,
 * so importing this entry adds nothing heavy to the first load.
 *
 * @packageDocumentation
 */

import { createElement } from 'react';
import type { ReactNode } from 'react';

import { ExternalSessionHostContext } from './session/consent-session-provider';

export { ConsentDialog } from './components/dialog/lazy-panel';
export type { ConsentDialogProps } from './components/dialog/panel.model';

/**
 * Marks a dialog island mounted beside an external page host (such as Astro's
 * `session-surfaces.ts`) that already renders the page's required persistent
 * links, so `InthProvider` inside the island does not render a second
 * `<nav data-testid="consent-persistent-links">`.
 *
 * @internal
 */
export const ConsentDialogHost = ({ children }: { children?: ReactNode }) =>
	createElement(ExternalSessionHostContext.Provider, { value: true }, children);
