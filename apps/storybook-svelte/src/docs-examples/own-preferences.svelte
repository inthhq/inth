<!-- #region docs:own-preferences title="src/lib/cookie-preferences.svelte" -->
<script lang="ts">
	import type { AllConsentNames } from '@inth/svelte';
	import { getConsentKernel, getConsentManager } from '@inth/svelte';

	const consent = getConsentManager();
	const kernel = getConsentKernel();
	const copy = $derived(consent.copy);

	let overrides = $state<Partial<Record<AllConsentNames, boolean>>>({});

	const checkedFor = (name: AllConsentNames): boolean =>
		overrides[name] ?? consent.has(name);

	const save = async () => {
		const payload: Partial<Record<AllConsentNames, boolean>> = {};
		for (const category of consent.getDisplayedConsents()) {
			if (category.name !== 'necessary') {
				payload[category.name] = checkedFor(category.name);
			}
		}
		await kernel.commands.save(payload);
		overrides = {};
	};
</script>

<fieldset>
	<legend>Cookie preferences</legend>
	{#each consent.getDisplayedConsents() as category (category.name)}
		<label>
			<input
				type="checkbox"
				checked={checkedFor(category.name)}
				disabled={category.name === 'necessary'}
				onchange={(event) => {
					overrides = {
						...overrides,
						[category.name]: event.currentTarget.checked,
					};
				}}
			/>
			{copy.consentTypes[category.name]?.title ?? category.name}
		</label>
	{/each}
</fieldset>
<button
	type="button"
	onclick={save}
>
	Save preferences
</button>
<!-- #endregion docs:own-preferences -->
