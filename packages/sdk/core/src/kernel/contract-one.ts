/**
 * The contract-1 chunk: today's kernel and rule evaluator, loaded by the
 * contract-2 kernel only when `/init` answers contract 1 (impl/sdk.md
 * §3.11).
 *
 * @packageDocumentation
 * @internal
 */

// oxlint-disable-next-line oxc/no-barrel-file -- The lazy chunk's one entry.
export { createKernel } from './index';
