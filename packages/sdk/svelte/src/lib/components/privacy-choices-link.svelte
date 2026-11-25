<script lang="ts">
	/**
	 * `PrivacyChoicesLink`: the footer link for US state opt-out regions that
	 * opens the preference dialog.
	 *
	 * It renders the title resolved from `presentation.optOutLink` (or the
	 * `variant` prop), with the California Privacy Protection Agency opt-out
	 * icon beside both Privacy Choices titles and no icon beside the
	 * statutory "Do Not Sell or Share My Personal Information" title.
	 * Activating it always opens the preference dialog and never records an
	 * opt-out on its own.
	 *
	 * It is also the way back into the dialog under an opt-in policy, in the
	 * US or the EU: it reads "Your Privacy Choices" there, with no opt-out
	 * icon, since no opt-out right is offered.
	 *
	 * Renders nothing when no policy has resolved yet, or when an external
	 * consent source owns consent.
	 *
	 * Under a contract-2 session the rights come from the envelope: the
	 * link shows while settings or a right link are offered, takes the
	 * text and the CPPA icon of a right that asks for it, and opens the
	 * Privacy Choices dialog, whose rights section presses them.
	 */
	import type { OptOutLinkVariant } from '@inth/sdk/surface-state';
	import { resolvePrivacyChoicesLink } from '@inth/sdk/surface-state';
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
	import type { Snippet } from 'svelte';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface, ignoreHostProp } from '../session-binding';
	import ConsentButton from './action-button.svelte';
	import OptOutIcon from './icons/opt-out-icon.svelte';

	let {
		children,
		variant,
		noStyle = true,
		...restProps
	}: {
		/**
		 * Custom link content. Defaults to the title resolved for the
		 * configured `presentation.optOutLink` or the `variant` prop.
		 */
		children?: Snippet;
		/**
		 * Override `presentation.optOutLink` for this link:
		 * `'privacy-choices'`, `'california-privacy-choices'`, or
		 * `'do-not-sell'`.
		 */
		variant?: OptOutLinkVariant;
		noStyle?: boolean;
		onclick?: (e: MouseEvent) => void;
		class?: string;
		'data-testid'?: string;
		[key: string]: unknown;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();

	const surface = getSessionSurface();

	const resolved = $derived(
		resolvePrivacyChoicesLink(consent.snapshot, consent.state.copy, {
			variant: variant ?? consent.state.presentation?.optOutLink,
		})
	);
	// Contract 2: the envelope's rights, not `snapshot.optOut`.
	const sessionLink = $derived.by(() => {
		if (!surface) {
			return null;
		}
		const { state } = surface;
		const iconRight = [
			...state.persistent.rights,
			...state.rightEntries.map((entry) => entry.control),
		].find((control) => control.icon === OPT_OUT_ICON_KIND);
		if (!(iconRight || state.settings || state.rightEntries.length > 0)) {
			return null;
		}
		return {
			icon: iconRight !== undefined,
			// The pack's text alone (§5): the right's label, else `link.privacy-choices`.
			label:
				(iconRight && state.text.labelOf(iconRight)?.text) ||
				state.slots['link.privacy-choices'],
			variant: iconRight ? ('privacy-choices' as const) : ('choices' as const),
		};
	});
	const optOutLink = $derived(surface ? sessionLink : resolved);
	// Contract 2: the pack's words, whatever the host passes (§5).
	$effect(() => {
		if (surface && children) {
			ignoreHostProp('PrivacyChoicesLink', 'children', 'text');
		}
		if (surface && variant !== undefined) {
			ignoreHostProp('PrivacyChoicesLink', 'variant', 'text');
		}
	});
</script>

{#if optOutLink}
	<ConsentButton
		action="open-consent-dialog"
		{noStyle}
		data-testid="privacy-choices-link"
		data-inth-rights={consent.snapshot.policyRule.rights.join(' ')}
		data-opt-out-variant={optOutLink.variant === 'choices'
			? undefined
			: optOutLink.variant}
		{...restProps}
	>
		{#if optOutLink.icon}<OptOutIcon
				class={theme.noStyle ? '' : legalLinkStyles.optOutIcon || ''}
				sized={!theme.noStyle}
			/>{/if}{#if children && !surface}{@render children()}{:else}{optOutLink.label}{/if}
	</ConsentButton>
{/if}
