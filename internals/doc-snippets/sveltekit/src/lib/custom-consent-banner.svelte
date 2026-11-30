<!-- #region docs:custom-banner -->
<script lang="ts">
	import { getConsentSession, getHeadlessConsent } from '@inth/svelte';
	import type { PresentationAction } from '@inth/svelte';

	const consent = getHeadlessConsent();
	const session = getConsentSession();

	const title = $derived(session?.text('banner.title')?.text ?? '');
	const description = $derived(session?.text('banner.body')?.text ?? '');

	const ACTION_SLOTS: Record<PresentationAction, string> = {
		accept: 'control.accept-all',
		customize: 'control.settings-link',
		dismiss: 'control.acknowledge',
		reject: 'control.reject-all',
		save: 'control.save',
	};

	const labelFor = (action: PresentationAction): string =>
		session?.text(ACTION_SLOTS[action])?.text ?? action;
</script>

{#if consent.banner.isVisible}
	<section
		class="custom-consent-banner"
		aria-label={title}
	>
		<h2>{title}</h2>
		<p>{description}</p>
		<!-- The policy decides which actions this visitor gets, and in what order. -->
		{#each consent.banner.actionGroups as group, index (index)}
			<div>
				{#each group as action (action)}
					<button
						type="button"
						data-primary={consent.banner.primaryActions.includes(action) ||
							undefined}
						onclick={() => consent.performAction(action)}
					>
						{labelFor(action)}
					</button>
				{/each}
			</div>
		{/each}
	</section>
{/if}

<style>
	.custom-consent-banner {
		position: fixed;
		inset: auto 1rem 1rem;
		max-width: 32rem;
		padding: 1rem;
		border: 1px solid currentColor;
		border-radius: 0.5rem;
		background: white;
	}
	.custom-consent-banner div {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
</style>
<!-- #endregion docs:custom-banner -->
