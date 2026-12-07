<script lang="ts">
	/**
	 * `PrivacyChoicesLink`: the footer link that opens the Privacy Choices
	 * dialog. Reads the policy's rights and wording from the session envelope,
	 * and shows the CPPA opt-out icon when a right asks for it.
	 */
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface } from '../session-binding';
	import ConsentButton from './action-button.svelte';
	import OptOutIcon from './icons/opt-out-icon.svelte';

	let {
		noStyle = true,
		...restProps
	}: {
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
		const persistentRights = state.persistent.rights;
		const entryRights = state.rightEntries.map((entry) => entry.control);
		const iconRight = [...persistentRights, ...entryRights].find(
			(control) => control.icon === OPT_OUT_ICON_KIND
		);
		let primaryRight = iconRight;
		if (primaryRight === undefined) {
			if (persistentRights.length === 1) {
				[primaryRight] = persistentRights;
			} else if (persistentRights.length === 0 && entryRights.length === 1) {
				[primaryRight] = entryRights;
			}
		}
		// Settings with nothing to show would not reopen the banner, so the
		// link would open nothing.
		const settingsHaveContent =
			(state.settings?.orderedActions.length ?? 0) > 0 ||
			state.rowViews.length > 0;
		if (!(iconRight || settingsHaveContent || state.rightEntries.length > 0)) {
			return null;
		}
		return {
			icon: iconRight !== undefined,
			label:
				(primaryRight ? state.text.persistentLinkLabel(primaryRight) : '') ||
				state.slots['link.privacy-choices'],
			variant: iconRight ? ('privacy-choices' as const) : ('choices' as const),
		};
	});
</script>

{#if sessionLink}
	<ConsentButton
		action="open-consent-dialog"
		{noStyle}
		data-testid="privacy-choices-link"
		{...restProps}
	>
		{sessionLink.label}{#if sessionLink.icon}<OptOutIcon
				class={theme.noStyle ? '' : legalLinkStyles.optOutIcon || ''}
				sized={!theme.noStyle}
			/>{/if}
	</ConsentButton>
{/if}
