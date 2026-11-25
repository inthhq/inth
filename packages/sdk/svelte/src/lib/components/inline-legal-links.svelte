<script lang="ts">
	import type { LegalLinks as LegalLinksType } from '@inth/sdk/engine';
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { resolveLegalLinkEntries } from '@inth/sdk/ui/utils';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface } from '../session-binding';
	import { sessionLegalLinkEntries } from './parts/session-legal-links.model';

	// No theme slot: the React and Vue legal links take only the stock link
	// class, and the description's slot belongs to the description.
	let {
		links,
		testIdPrefix,
	}: {
		links?: (keyof LegalLinksType)[] | null;
		testIdPrefix?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();

	const linkClassName = $derived(
		theme.noStyle ? undefined : legalLinkStyles.legalLink || undefined
	);

	const session = getSessionSurface();

	// Contract 2: the pack's link text, never the SDK's or the link's own label.
	const entries = $derived(
		session
			? sessionLegalLinkEntries(
					consent.state.legalLinks,
					links,
					session.state.text,
					session.session.view?.legalLinks
				)
			: resolveLegalLinkEntries(
					consent.state.legalLinks,
					links,
					consent.state.copy.legalLinks
				)
	);
</script>

<!--
	A space before the links and after each comma, as in React's
	`InlineLegalLinks`. Plain spaces collapse into one; a non-breaking space
	would not, and widened the gaps.
-->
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
					{link.label}{link.separated ? ',' : ''}
				</a>
				{#if link.separated}
					{' '}
				{/if}
			</span>
		{/each}
	</span>
{/if}
