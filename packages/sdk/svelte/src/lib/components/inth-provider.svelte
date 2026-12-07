<script lang="ts">
	import type { ConsentProviderRuntime } from '@inth/sdk/runtime';
	import { untrack } from 'svelte';

	import { createOwnedRuntime } from '../create-owned-runtime';
	import { createFirstPaintSession } from '../first-paint-session';
	import type { ConsentManagerOptions } from '../manager-options.model';
	import { modulePreloadMarker } from '../module-preload-marker';
	import {
		resolveProviderOptions,
		runtimeOptionsFor,
	} from '../resolve-provider-options';
	import type {
		ProviderOptionsInput,
		ProviderRuntimeProps,
	} from '../resolve-provider-options';
	import ProviderView from './provider-view.svelte';

	type InthProviderProps =
		| (ConsentManagerOptions &
				ProviderRuntimeProps & {
					options?: ProviderOptionsInput;
				})
		| (ProviderOptionsInput &
				ProviderRuntimeProps & {
					options: ConsentManagerOptions;
				});

	let props: InthProviderProps = $props();

	const options = $derived(resolveProviderOptions(props));

	// The runtime owns the policies session kernel and every side-effecting
	// module. When one is handed in, its owner is also responsible for
	// `start()` / `dispose()`.
	const externalRuntime = untrack(() => props.runtime);
	const ownedRuntime: ConsentProviderRuntime | undefined =
		externalRuntime === undefined
			? untrack(() => createOwnedRuntime(runtimeOptionsFor(options)))
			: undefined;
	const initialSession = untrack(() =>
		options.firstPaint ? createFirstPaintSession(options.firstPaint) : null
	);
	const preloadMarker = ownedRuntime
		? untrack(() => modulePreloadMarker(options))
		: '';
</script>

<ProviderView
	children={props.children}
	{options}
	runtime={externalRuntime ?? (ownedRuntime as ConsentProviderRuntime)}
	owned={ownedRuntime}
	{initialSession}
	{preloadMarker}
/>
