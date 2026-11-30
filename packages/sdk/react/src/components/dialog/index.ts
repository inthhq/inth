/**
 * `@inth/react/components/consent-dialog`: the consent dialog ("Your
 * Privacy Choices"). React apps draw settings in the banner; Astro's dialog
 * island mounts this.
 *
 * @packageDocumentation
 */

// oxlint-disable-next-line oxc/no-barrel-file -- The public component entry.
export { ConsentDialog } from './lazy-panel';
export type { ConsentDialogProps } from './panel.model';
