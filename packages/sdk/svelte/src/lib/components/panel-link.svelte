<script lang="ts">
	import type { PolicyRight } from '@inth/sdk/schema/types';
	import { optOutConsentSurface } from '@inth/sdk/surface-actions';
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
		/** @deprecated Ignored: link text comes from the policy wording. */
		children?: Snippet;
		right?: Exclude<PolicyRight, 'disclosure'>;
		noStyle?: boolean;
		onclick?: (e: MouseEvent) => void;
		'data-testid'?: string;
		[key: string]: unknown;
	} = $props();

	const isOptOut = $derived(right === 'opt-out');
	const optOutLink = $derived(
		isOptOut
			? resolveOptOutLink(
					consent.state.copy,
					consent.state.presentation?.optOutLink
				)
			: null
	);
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
	const showOptOutIcon = $derived(sessionRight?.icon === OPT_OUT_ICON_KIND);
	const defaultLabel = $derived.by(() => {
		if (!surface) {
			return 'Privacy settings';
		}
		return (
			(sessionRight
				? surface.state.text.persistentLinkLabel(sessionRight)
				: surface.state.slots['settingsLink.label']) || 'Privacy settings'
		);
	});

	const handleClick = function handleClick(e: MouseEvent) {
		onclick?.(e);
		if (surface && sessionRight && !e.defaultPrevented) {
			e.preventDefault();
			if (optOutLink?.variant === 'privacy-choices') {
				consent.state.setActiveUI('dialog');
			} else {
				void optOutConsentSurface(consent.kernel);
			}
		}
	};
</script>

{#if consent.state.hasConsentPreferences}
	<ConsentButton
		action={sessionRight ? 'custom-consent' : 'open-consent-dialog'}
		performDefaultAction={sessionRight ? false : undefined}
		{noStyle}
		data-testid="consent-dialog-link"
		data-right={right}
		onclick={handleClick}
		{...restProps}
	>
		{#if showOptOutIcon}<OptOutIcon
				class={theme.noStyle ? '' : legalLinkStyles.optOutIcon || ''}
				sized={!theme.noStyle}
			/>{/if}{defaultLabel}
	</ConsentButton>
{/if}
