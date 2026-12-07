/**
 * The script loader, as the engine's chunk imports it (`DeferredModules`,
 * and `InthProvider` for its `scripts`).
 *
 * Its own module, not `@inth/sdk/modules/script-loader`: a bundler such as
 * Turbopack keeps one chunk list per imported module, and the first-load
 * chunk's import of that module (`loadDeferredScriptLoader`) lists copies
 * of modules the engine's chunks already hold. An import of this module,
 * made from the engine's chunk, lists only the loader's own.
 *
 * @packageDocumentation
 * @internal
 */

// oxlint-disable-next-line oxc/no-barrel-file -- The loader's interface, under another module.
export * from '@inth/sdk/modules/script-loader';
