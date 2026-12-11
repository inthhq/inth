<script lang="ts">
	import type { LegalLinks as LegalLinksType } from '@inth/sdk/engine';
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { legalLinkNewTabCue } from '@inth/sdk/ui/utils';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface } from '../session-binding';
	import { sessionLegalLinkEntries } from './parts/session-legal-links.model';

	let {
		links,
		testIdPrefix,
	}: {
		links?: (keyof LegalLinksType)[] | null;
		testIdPrefix?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const opensInNewTab = $derived(consent.state.copy.common.opensInNewTab);

	const linkClassName = $derived(
		theme.noStyle ? undefined : legalLinkStyles.legalLink || undefined
	);

	const session = getSessionSurface();

	const entries = $derived(
		session
			? sessionLegalLinkEntries(
					consent.state.legalLinks,
					links,
					session.state.text,
					session.session.view?.legalLinks
				)
			: []
	);
</script>

{#if entries.length > 0}
	<span>
		{' '}
		{#each entries as link (link.key)}
			<span>
				<a
					href={link.href}
					target={link.target}
					rel={link.rel}
					class={linkClassName}
					data-testid={testIdPrefix ? `${testIdPrefix}-${link.key}` : undefined}
				>
					{link.label}{#if link.opensInNewTab}{#if link.separated}<span
								aria-hidden="true">,</span
							>{/if}<span class={surfaceStyles.visuallyHidden}
							>{legalLinkNewTabCue(link, opensInNewTab)}</span
						>{:else}{link.separated ? ',' : ''}{/if}
				</a>
				{#if link.separated}
					{' '}
				{/if}
			</span>
		{/each}
	</span>
{/if}
