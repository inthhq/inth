/**
 * Prepare the consent state for a Solid render and its matching hydration.
 * Pass the same value to `InthProvider` on the server and in the browser.
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- A package entry.
export { toSolidFirstPaint } from './runtime/session-first-paint.model';
export type { SolidFirstPaint } from './runtime/session-first-paint.model';
