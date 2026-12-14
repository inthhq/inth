<script lang="ts">
	/**
	 * `PrivacyChoicesLink`: the footer link for privacy choices. Reads the
	 * policy's rights and wording from the session envelope. Required marks
	 * take precedence over the regional icon. When it shows a right's
	 * title, such as California's "Do Not Sell or Share My Personal
	 * Information", a press exercises that right as the persistent link
	 * does and shows its status. Otherwise it opens the Privacy Choices
	 * dialog.
	 */
	import { showsOptOutIcon } from '@inth/sdk/surface-actions';
	import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
	import { rightExercised } from '@inth/sdk/ui/utils/envelope-surface';
	import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface, sessionControl } from '../session-binding';
	import ConsentButton from './action-button.svelte';
	import OptOutIcon from './icons/opt-out-icon.svelte';
	import PrivacyChoicesIcon from './icons/privacy-choices-icon.svelte';
	import NoticeAtCollectionLink from './notice-at-collection-link.svelte';

	let {
		noStyle = true,
		onclick,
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
		const rightLabel = primaryRight
			? state.text.persistentLinkLabel(primaryRight)
			: '';
		const icon = showsOptOutIcon(iconRight !== undefined, state.appearance);
		return {
			icon,
			label:
				rightLabel ||
				state.slots[
					persistentRights.length || entryRights.length
						? 'link.privacy-choices'
						: 'settingsLink.label'
				],
			// The right the label names: the link exercises it, as the
			// persistent link with the same title does.
			right: rightLabel === '' ? undefined : primaryRight,
			variant: icon ? ('privacy-choices' as const) : ('choices' as const),
		};
	});

	const signal = $derived(surface?.state.persistent.signalStatus ?? null);
	const signalLabel = $derived(
		surface && signal ? surface.state.text.labelOf(signal) : null
	);

	const handleClick = (event: MouseEvent) => {
		onclick?.(event);
		const right = sessionLink?.right;
		if (event.defaultPrevented || !(surface && right)) {
			return;
		}
		event.preventDefault();
		surface.actions('persistent').pressRight(right.id, surface.host);
	};
</script>

{#if sessionLink}
	<ConsentButton
		action="open-consent-dialog"
		{noStyle}
		data-testid="privacy-choices-link"
		{...restProps}
		onclick={handleClick}
	>
		{#if sessionLink.icon}{sessionLink.label}<OptOutIcon
				class={theme.noStyle ? '' : legalLinkStyles.optOutIcon || ''}
				sized={!theme.noStyle}
			/>{:else}<PrivacyChoicesIcon
				class={theme.noStyle ? '' : legalLinkStyles.privacyChoicesIcon || ''}
				data-testid="privacy-choices-icon"
				sized={!theme.noStyle}
			/>{sessionLink.label}{/if}
	</ConsentButton>{#if surface && sessionLink.right && rightExercised(sessionLink.right)}<output
			data-testid="privacy-choices-link-status"
			>{' '}{surface.state.exercisedText}</output
		>{/if}
{/if}<NoticeAtCollectionLink
	class={restProps.class}
/>{#if surface && signal}<output
		use:sessionControl={{ control: signal.id, surface }}
		data-inth-control={signal.id}
		data-testid="consent-control-signal-status"
		>{#if signalLabel && signalLabel.lang !== surface.state.text.language}<span
				lang={signalLabel.lang}
				dir={getTextDirection(signalLabel.lang)}>{signalLabel.text}</span
			>{:else}{signalLabel?.text ?? ''}{/if}</output
	>{/if}
