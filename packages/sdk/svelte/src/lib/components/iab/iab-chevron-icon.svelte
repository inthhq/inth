<script lang="ts">
	/** The preference centre's row chevron, as React's IAB panel draws it. */
	let { class: className, open }: { class?: string; open: boolean } = $props();
</script>

<svg
	aria-hidden="true"
	class={className}
	data-open={open}
	fill="none"
	height="14"
	stroke="currentColor"
	stroke-linecap="round"
	stroke-linejoin="round"
	stroke-width="2"
	viewBox="0 0 24 24"
	width="14"
>
	<path d="m9 18 6-6-6-6" />
</svg>
