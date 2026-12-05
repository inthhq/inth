// What `@inth/svelte/kit` resolves to in a browser build (the `browser`
// condition in package.json): the root, without the server modules.
export type { ConsentConfig } from '../config';
export { default as InthProvider } from './inth-provider.svelte';
