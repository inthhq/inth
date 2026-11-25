<!--
	@component
	The consent prompt's Close under a contract-2 session whose envelope
	offers one (the site's presentation asks for it): the Privacy Choices
	dialog's ×, in the top corner of the Card, Banner or Drawer. It shows no
	text; its name is the pack's `control.close`. The button itself is the
	header's or the collapsed Banner row's last child, with nothing around
	it, so the container's rules place it.

	@internal
-->
<script lang="ts">
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import type { PanelClose } from '@inth/sdk/ui/utils/envelope-primitives';

	import { sessionControl } from '../../session-binding';
	import type { SessionSurface } from '../../session-binding';
	import { textAttributes } from '../parts/category-group.model';
	import Icon from '../parts/icon.svelte';

	let {
		close,
		surface,
		noStyle = false,
		onclose,
	}: {
		close: PanelClose;
		surface: SessionSurface;
		noStyle?: boolean;
		onclose: () => void;
	} = $props();
</script>

<button
	type="button"
	class={noStyle ? undefined : surfaceStyles.close}
	aria-label={close.label.text}
	{...textAttributes(close.label)}
	data-inth-control={close.control.id}
	data-testid="consent-banner-close"
	use:sessionControl={{ control: close.control.id, surface }}
	onclick={onclose}
>
	<Icon
		name="close"
		size={16}
	/>
</button>
