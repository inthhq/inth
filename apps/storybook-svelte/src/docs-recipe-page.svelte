<script lang="ts">
	import { getConsentManager } from '@inth/svelte';
	import type { Snippet } from 'svelte';

	import '../../docs-recipe-page.css';

	let { children }: { children?: Snippet } = $props();

	// The site's own footer button, as React's recipe page has it. It reopens
	// the banner with its settings; the stock Privacy Choices link reads the
	// pack's own label instead.
	const consent = getConsentManager();
</script>

<!-- The plain page the design recipes render over. Demo scaffolding only. -->
<div class="recipe-page">
	<header>
		<strong>Northwind Coffee</strong>
		<nav aria-label="Main">
			<a href="#menu">Menu</a>
			<a href="#stores">Stores</a>
			<a href="#about">About</a>
		</nav>
	</header>
	<main>
		<h1>Fresh roasts, delivered weekly</h1>
		<p>
			Pick a roast, choose how often it arrives, and change your plan any time.
			Every bag is roasted the day before it ships.
		</p>
		<div class="recipe-page__cards">
			<section>
				<h2>Light</h2>
				<p>Bright and floral, with a clean finish.</p>
			</section>
			<section>
				<h2>Medium</h2>
				<p>Balanced, with notes of caramel and cocoa.</p>
			</section>
			<section>
				<h2>Dark</h2>
				<p>Heavy body and a smoky, bittersweet edge.</p>
			</section>
		</div>
	</main>
	<footer>
		<span>© Northwind Coffee</span>
		<button
			type="button"
			onclick={() => consent.setActiveUI('dialog')}
		>
			Privacy settings
		</button>
	</footer>
	{@render children?.()}
</div>
