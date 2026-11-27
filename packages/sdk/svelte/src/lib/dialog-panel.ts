/**
 * `@inth/svelte/dialog-panel`: the consent dialog without the deferred
 * wrapper.
 *
 * `ConsentRuntimeProvider` is `InthProvider` for a runtime the surface is
 * handed, without the code `InthProvider` carries to create one.
 *
 * @packageDocumentation
 */

export { default as ConsentDialogPanel } from './components/dialog/dialog.svelte';
export type { ConsentDialogProps } from './components/dialog/panel-props.model';
export { default as ConsentRuntimeProvider } from './components/runtime-provider.svelte';
