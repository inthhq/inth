<script lang="ts">
	import type { Snippet } from 'svelte';
	import { untrack } from 'svelte';

	import { setSessionStore } from '../../session-binding';
	import type { SessionStore } from '../../session-binding';

	let {
		children,
		store,
	}: {
		children: Snippet;
		store: SessionStore;
	} = $props();

	setSessionStore(untrack(() => store));
</script>

{@render children()}
