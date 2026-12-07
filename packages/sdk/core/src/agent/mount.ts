/**
 * Mount the consent tools on a runtime's kernel. The runtime loads this
 * module on demand, only when its `agent` option is set, so a page that
 * never turns the tools on ships none of them.
 *
 * Built as one self-contained file (see `rslib.config.ts`): it carries its
 * own copy of the helpers it shares with the consent surfaces, so loading
 * it never splits those out of a page's first-load chunks. The state those
 * helpers keep per kernel lives in `libs/shared-registry.ts`, so both
 * copies act on the same surfaces.
 *
 * @packageDocumentation
 */

// oxlint-disable-next-line oxc/no-barrel-file -- The on-demand chunk's entry.
export { mountConsentAgent } from './mount-agent';
