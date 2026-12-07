<script lang="ts">
	/**
	 * Level 2 (impl/sdk.md §4.4): binds a button to an envelope control. It
	 * carries `data-inth-control`, joins the render check and presses the
	 * control through the session on click, so a custom part cannot bypass
	 * confirmations, signal locks or locked labels. Its role and state come
	 * from the control's kind: a switch is a `switch` whose `aria-checked`
	 * follows the session and the stock draft. A locked control renders the
	 * pack's text; `children` and `aria-label` cannot replace it.
	 *
	 * @example
	 * ```svelte
	 * <Control control="reject-all" class="my-button">Reject</Control>
	 * ```
	 */
	import type { SurfaceSource } from '@inth/sdk/ui/utils/envelope-controller';
	import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	import {
		controlLabel,
		optOutIcon,
	} from '../../components/session-links.svelte';
	import {
		getSessionSurface,
		refuseOverride,
		sessionControl,
	} from '../../session-binding';
	import { getConsentSession } from '../../session.svelte';

	const SWITCH_KINDS = new Set([
		'purpose-switch',
		'operation-switch',
		'separate-switch',
		'consent-step',
		'objection-switch',
	]);

	let {
		control,
		source = 'custom-ui',
		children,
		onclick,
		...restProps
	}: Omit<
		HTMLButtonAttributes,
		'children' | 'role' | 'aria-checked' | 'aria-pressed'
	> & {
		/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
		control: string;
		/** Recorded as the act's source. Defaults to `custom-ui`. */
		source?: SurfaceSource;
		children?: Snippet;
	} = $props();

	const consent = getConsentSession();
	const surface = getSessionSurface();
	const bound = $derived(consent?.control(control));
	const entry = $derived(bound?.control);
	const isSwitch = $derived(
		entry !== undefined && SWITCH_KINDS.has(entry.kind)
	);
	const locked = $derived(
		entry !== undefined &&
			surface !== null &&
			isLocked(entry, surface.state.text)
	);
	const domProps = $derived.by(() => {
		if (
			!(locked && ('aria-label' in restProps || 'aria-labelledby' in restProps))
		) {
			return restProps;
		}
		refuseOverride(`${control}'s accessible name`);
		const {
			'aria-label': _label,
			'aria-labelledby': _labelledBy,
			...rest
		} = restProps;
		return rest;
	});
	$effect(() => {
		if (locked && children) {
			refuseOverride(`${control}'s text`);
		}
	});

	const handleClick = function handleClick(
		event: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		onclick?.(event);
		if (!event.defaultPrevented) {
			bound?.press({ source });
		}
	};
</script>

<!-- A control the envelope does not offer renders nothing to press. -->
{#if !(surface && !entry)}
	<button
		type="button"
		{...domProps}
		role={isSwitch ? 'switch' : undefined}
		aria-checked={isSwitch ? bound?.checked === true : undefined}
		disabled={entry?.disabled === true || restProps.disabled}
		data-inth-control={control}
		use:sessionControl={{ control, surface }}
		onclick={handleClick}
	>
		{#if locked && entry && surface}
			{@render controlLabel(surface.state.text, entry)}{@render optOutIcon(
				entry
			)}
		{:else}
			{@render children?.()}
		{/if}
	</button>
{/if}
