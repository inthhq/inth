<script lang="ts">
	/**
	 * `PrivacyChoicesLink`: the footer link that opens the Privacy Choices
	 * dialog. Reads the policy's rights and wording from the session envelope,
	 * and shows the CPPA opt-out icon in every region.
	 */
	import type { OptOutLinkVariant } from '@inth/sdk/surface-state';
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
	import { warnIgnoredPrivacyChoicesLinkProps } from '@inth/sdk/ui/utils/privacy-choices-link-warning';
	import type { Snippet } from 'svelte';

	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface } from '../session-binding';
	import ConsentButton from './action-button.svelte';
	import OptOutIcon from './icons/opt-out-icon.svelte';

	let {
		children,
		variant,
		noStyle = true,
		...restProps
	}: {
		/** @deprecated Ignored on the policies session: the active policy decides the link's label and icon. */
		children?: Snippet;
		/** @deprecated Ignored on the policies session: the active policy decides the link's label and icon. */
		variant?: OptOutLinkVariant;
		noStyle?: boolean;
		onclick?: (e: MouseEvent) => void;
		class?: string;
		'data-testid'?: string;
		[key: string]: unknown;
	} = $props();

	const theme = getThemeContext();
	const surface = getSessionSurface();

	const sessionLink = $derived.by(() => {
		if (!surface) {
			return null;
		}
		const { state } = surface;
		const iconRight = [
			...state.persistent.rights,
			...state.rightEntries.map((entry) => entry.control),
		].find((control) => control.icon === OPT_OUT_ICON_KIND);
		// Settings with nothing to show would not reopen the banner, so the
		// link would open nothing.
		const settingsHaveContent =
			(state.settings?.orderedActions.length ?? 0) > 0 ||
			state.rowViews.length > 0;
		if (!(iconRight || settingsHaveContent || state.rightEntries.length > 0)) {
			return null;
		}
		return {
			label: iconRight
				? state.text.persistentLinkLabel(iconRight)
				: state.slots['link.privacy-choices'],
			variant: iconRight ? ('privacy-choices' as const) : ('choices' as const),
		};
	});

	$effect(() => {
		if (surface) {
			warnIgnoredPrivacyChoicesLinkProps({
				children: Boolean(children),
				variant: variant !== undefined,
			});
		}
	});
</script>

{#if sessionLink}
	<ConsentButton
		action="open-consent-dialog"
		{noStyle}
		data-testid="privacy-choices-link"
		{...restProps}
	>
		{sessionLink.label}<OptOutIcon
			class={theme.noStyle ? '' : legalLinkStyles.optOutIcon || ''}
			sized={!theme.noStyle}
		/>
	</ConsentButton>
{/if}
