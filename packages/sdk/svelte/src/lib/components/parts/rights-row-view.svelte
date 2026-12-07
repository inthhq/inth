<script lang="ts">
	/**
	 * The rights row's markup (LAW-01, RIGHT-01..06): the title, a segmented
	 * control of Opt out and Allow, and the confirmation that opting back in
	 * needs, in place. Contract 1 feeds it from the kernel
	 * (`rights-row.svelte`); contract 2 from the envelope (`envelopePanel`),
	 * so both draw the same DOM.
	 *
	 * @internal
	 */
	import type { RightOption } from '@inth/sdk/engine';
	import {
		revealInScrollBody,
		scheduleReveal,
	} from '@inth/sdk/ui/primitives/surface';
	import styles from '@inth/sdk/ui/styles/components/consent-dialog';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';
	import { untrack } from 'svelte';

	import { getThemeContext } from '../../get-theme-context';
	import { sessionControl } from '../../session-binding';
	import type { SessionControlParams } from '../../session-binding';
	import ConsentButton from '../action-button.svelte';
	import { textAttributes } from './category-group.model';
	import Icon from './icon.svelte';
	import type {
		RightsRowConfirm,
		RightsRowTestIds,
		RightsRowText,
	} from './rights-row.model';
	import { cx, part } from './surface-parts.model';
	import { useSurfaceSession } from './use-surface-session.svelte';

	let {
		idPrefix,
		idKey,
		testIds,
		title,
		description,
		locked,
		selected,
		groupLabel,
		protectLabel,
		allowLabel,
		confirm,
		onPress,
		rowControl,
		rowAttributes,
		themeKey,
		noStyle = false,
	}: {
		/** Prefix for the row's element ids, one per layer (SR-05). */
		idPrefix: string;
		/** The right's key in element ids: `sale` for contract 1's row. */
		idKey: string;
		testIds: RightsRowTestIds;
		title: RightsRowText;
		/** Under the title, or in the note box while locked. */
		description?: RightsRowText | null;
		/** Only the selected option can be chosen (GPC-03). */
		locked: boolean;
		selected: RightOption;
		/** The options group's accessible name. */
		groupLabel: string;
		protectLabel: string;
		allowLabel: string;
		confirm: RightsRowConfirm;
		onPress: (option: RightOption) => void | Promise<void>;
		/** Contract 2: binds the row to the right's control for the render check. */
		rowControl?: SessionControlParams;
		rowAttributes?: Readonly<Record<string, string | undefined>>;
		/** The `theme.slots` key that styles the row. */
		themeKey?: AllThemeKeys;
		noStyle?: boolean;
	} = $props();

	const OPTIONS: readonly RightOption[] = ['protect', 'allow'];

	const theme = getThemeContext();
	const surface = useSurfaceSession();

	let confirmEl = $state<HTMLDivElement | null>(null);
	let cancelEl = $state<HTMLButtonElement | null>(null);
	let allowEl = $state<HTMLButtonElement | null>(null);

	const open = $derived(confirm.open);
	const nudges = $derived(confirm.nudges);
	const ids = $derived({
		cancel: `${idPrefix}-${idKey}-confirm-cancel`,
		confirmDescription: `${idPrefix}-${idKey}-confirm-description`,
		confirmTitle: `${idPrefix}-${idKey}-confirm-title`,
		description: `${idPrefix}-${idKey}-description`,
		panel: `${idPrefix}-${idKey}-confirm`,
		title: `${idPrefix}-${idKey}-title`,
	});
	const rowPart = $derived(part(themeKey, theme.theme, styles.right, noStyle));
	const hasConfirmDescription = $derived(
		confirm.description !== undefined && confirm.description !== ''
	);

	// Focus follows the confirmation: Cancel when it opens (RIGHT-06), the
	// invoking Allow when it closes from inside it.
	let wasOpen = false;
	$effect(() => {
		const isOpen = open;
		return untrack(() => {
			const panel = confirmEl;
			let cancelReveal: (() => void) | undefined;
			if (isOpen && !wasOpen) {
				cancelEl?.focus({ preventScroll: true });
				// Bring the question into view in the scroll body only, once it
				// has started to open, unless the surface moved on (RIGHT-07,
				// LAY-05, PERM-16).
				const { session } = surface;
				const { token } = session.getState();
				cancelReveal = scheduleReveal(
					() => {
						if (panel) {
							revealInScrollBody(panel);
						}
					},
					{ isCurrent: () => session.isCurrent(token) }
				);
			} else if (
				!isOpen &&
				wasOpen &&
				panel &&
				(panel.contains(document.activeElement) ||
					document.activeElement === document.body)
			) {
				allowEl?.focus({ preventScroll: true });
			}
			wasOpen = isOpen;
			return cancelReveal;
		});
	});

	// Replay the shake on every nudge; the red ring stays until it closes.
	$effect(() => {
		const count = nudges;
		untrack(() => {
			const panel = confirmEl;
			if (!panel || count === 0) {
				return;
			}
			panel.dataset.nudged = 'false';
			void panel.offsetWidth;
			panel.dataset.nudged = 'true';
			cancelEl?.focus({ preventScroll: true });
		});
	});
</script>

<section
	class={rowPart.class}
	style={rowPart.style}
	{...rowAttributes}
	aria-labelledby={ids.title}
	data-testid={testIds.row}
	use:sessionControl={rowControl}
>
	<div>
		<h3
			class={cx(noStyle, styles.rightTitle)}
			id={ids.title}
			{...textAttributes(title)}
		>
			{title.text}
		</h3>
		{#if !locked && description}
			<p
				class={cx(noStyle, styles.rightDescription)}
				id={ids.description}
				{...textAttributes(description)}
			>
				{description.text}
			</p>
		{/if}
	</div>
	{#if locked && description}
		<div
			class={cx(noStyle, styles.note)}
			id={ids.description}
			{...textAttributes(description)}
		>
			<span>{description.text}</span>
		</div>
	{/if}
	<!-- Pressed buttons in a group, never radios (RIGHT-01); a fieldset
	     would bring its own border and legend. -->
	<div
		class={cx(noStyle, styles.segmented)}
		role="group"
		aria-label={groupLabel}
		aria-describedby={description ? ids.description : undefined}
		data-selected={selected === 'protect' ? '0' : '1'}
	>
		<span
			class={cx(noStyle, styles.segmentedThumb)}
			aria-hidden="true"
		></span>
		{#each OPTIONS as option (option)}
			{@const pressed = selected === option}
			{#if option === 'allow'}
				<button
					bind:this={allowEl}
					type="button"
					class={cx(noStyle, styles.segmentedOption)}
					aria-pressed={pressed}
					aria-disabled={locked && !pressed ? true : undefined}
					data-right-option={option}
					data-testid={testIds[option]}
					onclick={() => {
						void onPress(option);
					}}
				>
					<span
						class={cx(noStyle, styles.segmentedCheck)}
						aria-hidden="true"
					>
						<Icon
							name="check"
							size={13}
						/>
					</span>
					{allowLabel}
				</button>
			{:else}
				<!-- Under GPC only the unselected option is disabled (GPC-03). -->
				<button
					type="button"
					class={cx(noStyle, styles.segmentedOption)}
					aria-pressed={pressed}
					aria-disabled={locked && !pressed ? true : undefined}
					data-right-option={option}
					data-testid={testIds[option]}
					onclick={() => {
						void onPress(option);
					}}
				>
					<span
						class={cx(noStyle, styles.segmentedCheck)}
						aria-hidden="true"
					>
						<Icon
							name="check"
							size={13}
						/>
					</span>
					{protectLabel}
				</button>
			{/if}
		{/each}
	</div>
	<div
		class={cx(noStyle, expandStyles.panel, styles.bleed)}
		id={ids.panel}
		data-open={open}
		inert={!open}
	>
		<div class={cx(noStyle, expandStyles.inner)}>
			<!-- A labelled group, as the dialog's confirmation is; a fieldset
			     would bring its own border and legend. -->
			<div
				bind:this={confirmEl}
				class={cx(noStyle, styles.confirm)}
				role="group"
				aria-labelledby={ids.confirmTitle}
				aria-describedby={hasConfirmDescription
					? ids.confirmDescription
					: undefined}
				data-nudged={nudges > 0}
				data-testid={testIds.confirm}
			>
				<p
					class={cx(noStyle, styles.confirmTitle)}
					id={ids.confirmTitle}
				>
					{confirm.title}
				</p>
				{#if hasConfirmDescription}
					<p
						class={cx(noStyle, styles.confirmDescription)}
						id={ids.confirmDescription}
					>
						{confirm.description}
					</p>
				{/if}
				<div class={cx(noStyle, styles.confirmActions)}>
					<ConsentButton
						onref={(element) => {
							cancelEl = element;
						}}
						action="custom-consent"
						performDefaultAction={false}
						variant="neutral"
						mode="stroke"
						{noStyle}
						id={ids.cancel}
						data-testid={testIds.confirmCancel}
						onclick={() => confirm.onCancel()}
					>
						{confirm.cancel}
					</ConsentButton>
					<ConsentButton
						action="custom-consent"
						performDefaultAction={false}
						variant="neutral"
						mode="stroke"
						{noStyle}
						data-testid={testIds.confirmAllow}
						onclick={() => {
							void confirm.onAllow();
						}}
					>
						{confirm.allow}
					</ConsentButton>
				</div>
			</div>
		</div>
	</div>
</section>
