<script lang="ts">
	/**
	 * A category switch: a `role="switch"` button the row names with
	 * `aria-labelledby` and describes with `aria-describedby` (SR-06). Never
	 * `disabled` for a vendor (CAT-03); a category that cannot change shows
	 * "Always on" instead of a switch. Takes the `toggle` theme slot, as
	 * the `ConsentWidget` switch does. Under contract 2 it binds to its
	 * envelope control (`control`) and shows a locked one as disabled.
	 */
	import styles from '@inth/sdk/ui/styles/components/consent-dialog';

	import { getThemeContext } from '../../get-theme-context';
	import { sessionControl } from '../../session-binding';
	import type { SessionControlParams } from '../../session-binding';
	import { part } from './surface-parts.model';

	let {
		checked,
		onCheckedChange,
		size = 'default',
		noStyle = false,
		disabled,
		labelledby,
		describedby,
		testId,
		attributes,
		control,
	}: {
		checked: boolean;
		onCheckedChange: (checked: boolean) => void;
		/** The vendor table's switches are smaller. */
		size?: 'default' | 'small';
		noStyle?: boolean;
		/** Shows but cannot change (contract 2: a locked control). */
		disabled?: boolean;
		labelledby?: string;
		describedby?: string;
		testId?: string;
		/** Extra attributes (contract 2: `data-inth-control`, `data-inth-carrier`). */
		attributes?: Readonly<Record<string, string | undefined>>;
		/** Binds the switch to its envelope control for the render check (contract 2). */
		control?: SessionControlParams;
	} = $props();

	const theme = getThemeContext();
	const attrs = $derived(part('toggle', theme.theme, styles.switch, noStyle));
</script>

<!-- A switch, not a checkbox: it applies or stages at once, and screen
     readers announce on and off. -->
<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-labelledby={labelledby}
	aria-describedby={describedby}
	class={attrs.class}
	style={attrs.style}
	data-size={size === 'small' ? 'small' : undefined}
	data-state={checked ? 'checked' : 'unchecked'}
	data-testid={testId}
	{disabled}
	{...attributes}
	use:sessionControl={control}
	onclick={() => onCheckedChange(!checked)}
></button>
