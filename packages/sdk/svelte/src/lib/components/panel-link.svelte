<script lang="ts">
	import type { PolicyRight } from '@inth/sdk/schema/types';
	import { activateOptOutLink } from '@inth/sdk/surface-actions';
	import { resolveOptOutLink } from '@inth/sdk/surface-state';
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
	import type { Snippet } from 'svelte';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface, ignoreHostProp } from '../session-binding';
	import ConsentButton from './action-button.svelte';
	import OptOutIcon from './icons/opt-out-icon.svelte';

	const consent = getConsentContext();
	const surface = getSessionSurface();
	const theme = getThemeContext();

	let {
		children,
		right,
		noStyle = true,
		onclick,
		...restProps
	}: {
		children?: Snippet;
		right?: Exclude<PolicyRight, 'disclosure'>;
		noStyle?: boolean;
		onclick?: (e: MouseEvent) => void;
		'data-testid'?: string;
		[key: string]: unknown;
	} = $props();

	const isOptOut = $derived(right === 'opt-out');
	// Contract 2: `right="opt-out"` presses the envelope's opt-out right
	// link through the session (`widget` source) under the pack's label;
	// otherwise the link opens settings under `settingsLink.label`. Host
	// children never replace the pack's words.
	const sessionRight = $derived(
		surface && isOptOut
			? (surface.state.persistent.rights[0] ??
					surface.state.envelope?.controls.find(
						(control) => control.kind === 'right-link'
					))
			: undefined
	);
	$effect(() => {
		if (surface && children) {
			ignoreHostProp('ConsentDialogLink', 'children', 'text');
		}
	});
	const optOutLink = $derived(
		isOptOut && !surface
			? resolveOptOutLink(
					consent.state.copy,
					consent.state.presentation?.optOutLink
				)
			: null
	);
	const showOptOutIcon = $derived(
		surface
			? sessionRight?.icon === OPT_OUT_ICON_KIND
			: optOutLink?.variant === 'privacy-choices'
	);
	const sessionLabel = $derived.by(() => {
		if (!surface) {
			return null;
		}
		return sessionRight
			? surface.state.text.label(sessionRight)
			: surface.state.slots['settingsLink.label'];
	});
	const defaultLabel = $derived(
		sessionLabel ??
			(optOutLink
				? optOutLink.label
				: consent.state.copy.consentManagerDialog.title)
	);

	const handleClick = function handleClick(e: MouseEvent) {
		onclick?.(e);
		if (surface && sessionRight && !e.defaultPrevented) {
			e.preventDefault();
			surface.actions('persistent').pressRight(sessionRight.id, surface.host);
		} else if (optOutLink && !e.defaultPrevented) {
			e.preventDefault();
			void activateOptOutLink(consent.kernel, optOutLink.variant);
		}
	};
</script>

{#if consent.state.hasConsentPreferences || surface?.state.settings}
	<ConsentButton
		action={sessionRight ? 'custom-consent' : 'open-consent-dialog'}
		performDefaultAction={sessionRight ? false : undefined}
		{noStyle}
		data-testid="consent-dialog-link"
		data-inth-rights={consent.snapshot.policyRule.rights.join(' ')}
		data-right={right}
		data-opt-out-variant={optOutLink?.variant}
		onclick={handleClick}
		{...restProps}
	>
		{#if showOptOutIcon}<OptOutIcon
				class={theme.noStyle ? '' : legalLinkStyles.optOutIcon || ''}
				sized={!theme.noStyle}
			/>{/if}{#if children && !surface}{@render children()}{:else}{defaultLabel}{/if}
	</ConsentButton>
{/if}
