'use client';

/**
 * `@inth/react/consent-dialog`: the deferred `ConsentDialog`, which Astro's
 * dialog island mounts; React apps draw settings in the banner. Its implementation and styles
 * load when the dialog first opens, or earlier when something preloads it,
 * so importing this entry adds nothing heavy to the first load.
 *
 * @packageDocumentation
 */

export { ConsentDialog } from './components/dialog/lazy-panel';
export type { ConsentDialogProps } from './components/dialog/panel.model';
