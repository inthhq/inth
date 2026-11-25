<script lang="ts">
	import {
		getDataDisabled,
		getSwitchState,
		toggleSwitchValue,
	} from '@inth/sdk/ui/primitives';
	import type { Snippet } from 'svelte';
	import type { Action, ActionReturn } from 'svelte/action';
	import type { HTMLAttributes } from 'svelte/elements';

	import { setSwitchRootContext } from './get-switch-root-context';

	type ButtonAction = readonly [Action<HTMLButtonElement, never>, unknown];

	let {
		action,
		children,
		class: className,
		checked = $bindable(false),
		disabled = false,
		onclick,
		onkeydown,
		type = 'button',
		...restProps
	}: HTMLAttributes<HTMLButtonElement> & {
		action?: ButtonAction;
		children?: Snippet;
		class?: string;
		checked?: boolean;
		disabled?: boolean;
		type?: 'button' | 'submit' | 'reset';
	} = $props();

	// `{@attach}` needs Svelte 5.29; the package supports 5.20, so an action
	// on the inner button is passed in and applied with `use:`.
	const applyAction = function applyAction(
		node: HTMLButtonElement,
		pair: ButtonAction | undefined
	) {
		const start = (next: ButtonAction | undefined) =>
			(next?.[0] as Action<HTMLButtonElement, unknown> | undefined)?.(
				node,
				next?.[1]
			) as ActionReturn<unknown> | undefined;
		let current = pair;
		let handle = start(pair);
		return {
			destroy() {
				handle?.destroy?.();
			},
			update(next: ButtonAction | undefined) {
				if (next?.[0] === current?.[0]) {
					handle?.update?.(next?.[1]);
				} else {
					handle?.destroy?.();
					handle = start(next);
				}
				current = next;
			},
		};
	};

	const dataState = $derived(getSwitchState(checked));
	const dataDisabled = $derived(getDataDisabled(disabled));

	const setChecked = function setChecked(nextChecked: boolean) {
		if (disabled) {
			return;
		}

		checked = nextChecked;
	};

	const toggle = function toggle() {
		setChecked(toggleSwitchValue(checked));
	};

	const handleClick = function handleClick(
		event: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		toggle();
		onclick?.(event);
	};

	const handleKeyDown = function handleKeyDown(
		event: KeyboardEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		if (event.key === 'Enter') {
			event.preventDefault();
			toggle();
		}
		onkeydown?.(event);
	};

	setSwitchRootContext({
		get checked() {
			return checked;
		},
		get disabled() {
			return disabled;
		},
		toggle,
	});
</script>

<button
	use:applyAction={action}
	{type}
	role="switch"
	aria-checked={checked}
	class={className}
	data-slot="switch"
	data-state={dataState}
	data-disabled={dataDisabled}
	{disabled}
	{...restProps}
	onclick={handleClick}
	onkeydown={handleKeyDown}
>
	{@render children?.()}
</button>
