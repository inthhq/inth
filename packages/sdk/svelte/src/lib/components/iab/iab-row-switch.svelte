<script lang="ts">
	/** A small switch for an IAB row, purpose vendor or ad tech provider. */
	import switchStyles from '@inth/sdk/ui/styles/components/switch';

	import { Switch } from '../../primitives';
	import { cx } from '../parts/surface-parts.model';

	let {
		label,
		checked,
		noStyle = false,
		onCheckedChange,
	}: {
		label: string;
		checked: boolean;
		noStyle?: boolean;
		onCheckedChange: (next: boolean) => void;
	} = $props();
</script>

<Switch.Root
	aria-label={label}
	{checked}
	onclick={() => onCheckedChange(!checked)}
	class={cx(noStyle, switchStyles.root)}
	data-size="small"
>
	<Switch.Control class={cx(noStyle, switchStyles.track)}>
		<Switch.Thumb class={cx(noStyle, switchStyles.thumb)} />
	</Switch.Control>
</Switch.Root>
