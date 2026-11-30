<!--
	@component
	The SvelteKit root: renders the policies session provider from the state
	`loadConsent` returned, so the banner is in the server HTML for visitors who
	owe a choice and never flashes for returning visitors.

	```svelte
	<script lang="ts">
		import { ConsentBanner } from '@inth/svelte';
		import { InthProvider } from '@inth/svelte/kit';

		let { children, data } = $props();
	</script>

	<InthProvider state={data.consent}>
		{@render children()}
		<ConsentBanner />
	</InthProvider>
	```
-->
<script lang="ts">
	import type { ConsentProviderRuntime } from '@inth/sdk/runtime';
	import { importChunk } from '@inth/sdk/runtime/import-chunk';
	import { BROWSER } from 'esm-env';
	import type { Snippet } from 'svelte';
	import { onDestroy, untrack } from 'svelte';

	// A stand-in in the browser build: see `../deferred/server-root.ts`.
	import { createServerRoot } from '#server-root';

	import ProviderView from '../components/provider-view.svelte';
	import { createDeferredRuntime } from '../deferred/create-deferred-runtime';
	import type { EngineFactory } from '../deferred/create-deferred-runtime';
	import type * as EngineModule from '../deferred/engine';
	import { readConsentBoot } from '../deferred/read-consent-boot';
	import { createFirstPaintSession } from '../first-paint-session';
	import type {
		ConsentManagerOptions,
		InthProviderState,
	} from '../manager-options.model';
	import { modulePreloadMarker } from '../module-preload-marker';
	import {
		resolveProviderOptions,
		runtimeOptionsFor,
	} from '../resolve-provider-options';
	import type { ProviderOptionsInput } from '../resolve-provider-options';
	import { assertRemovedOptionsAbsent } from '../selected-mode';
	import type { SvelteConsentSession } from '../session-binding';

	type InthProviderProps = Omit<ConsentManagerOptions, 'mode'> & {
		children?: Snippet;
		/** `data.consent`, from `loadConsent` in `+layout.server.ts`. */
		state: InthProviderState;
	};

	let props: InthProviderProps = $props();

	untrack(() =>
		assertRemovedOptionsAbsent(
			props as unknown as Record<string, unknown>,
			'@inth/svelte/kit'
		)
	);

	const options = $derived.by((): ProviderOptionsInput => {
		const { state, ...rest } = props;
		const base = resolveProviderOptions(rest);
		const merged: ProviderOptionsInput = {
			...base,
			firstPaint: base.firstPaint ?? state.firstPaint,
			initialPrivacySignals:
				base.initialPrivacySignals ?? state.initialPrivacySignals,
			mode: state.mode,
			projectUrl: base.projectUrl ?? state.projectUrl ?? state.routePrefix,
			routePrefix: base.routePrefix ?? state.routePrefix,
		};
		if (state.overrides || base.overrides) {
			merged.overrides = { ...state.overrides, ...base.overrides };
		}
		return merged;
	});
	const readOptions = () => untrack(() => options);
	const readRuntimeOptions = () => runtimeOptionsFor(readOptions());

	interface RootPlan {
		runtime?: ConsentProviderRuntime;
		initialSession: SvelteConsentSession | null;
		boot: string;
		preloadMarker: string;
	}

	const loadEngineChunk = (): Promise<typeof EngineModule> =>
		importChunk(
			() => import('../deferred/engine'),
			(module) =>
				typeof module.createRootEngine === 'function' ? module : undefined
		);

	const loadEngine = async (): Promise<EngineFactory> => {
		const engine = await loadEngineChunk();
		return () => {
			const built = engine.createRootEngine({
				options: readRuntimeOptions(),
				state: untrack(() => props.state),
			});
			return {
				runtime: built.runtime,
				updateOptions: (next) => next,
			};
		};
	};

	const planRoot = (): RootPlan => {
		const { firstPaint } = props.state;
		if (!BROWSER) {
			const server = createServerRoot({
				options: readOptions(),
				runtimeOptions: readRuntimeOptions(),
				state: props.state,
			});
			return {
				boot: server.boot,
				initialSession: firstPaint ? createFirstPaintSession(firstPaint) : null,
				preloadMarker: server.preloadMarker,
				runtime: server.runtime,
			};
		}
		const read = readConsentBoot();
		if (!read) {
			return {
				boot: '',
				initialSession: firstPaint ? createFirstPaintSession(firstPaint) : null,
				preloadMarker: '',
			};
		}
		return {
			boot: read.html,
			initialSession: createFirstPaintSession(read.boot.f),
			preloadMarker: read.boot.d
				? ''
				: modulePreloadMarker(readOptions(), { engine: true }),
			runtime: createDeferredRuntime({
				boot: read.boot,
				loadEngine,
				options: readOptions,
			}),
		};
	};

	const plan = untrack(planRoot);
	let runtime = $state.raw(plan.runtime);

	if (!plan.runtime) {
		let active = true;
		onDestroy(() => {
			active = false;
		});
		void (async () => {
			const engine = await loadEngineChunk();
			if (!active) {
				return;
			}
			const built = engine.createRootEngine({
				options: readRuntimeOptions(),
				state: untrack(() => props.state),
			});
			({ runtime } = built);
		})();
	}
</script>

{#if runtime}
	<ProviderView
		children={props.children}
		{options}
		{runtime}
		owned={runtime}
		initialSession={plan.initialSession}
		preloadMarker={plan.preloadMarker}
		boot={plan.boot}
	/>
{/if}
