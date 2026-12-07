<!--
	@component
	Contract 2: the envelope's right links as Privacy Choices rights rows
	(impl/sdk.md §4.2, §10.7), drawn by contract 1's view. Opt out exercises
	the right at once; Allow on an exercised right asks for the two-step
	lift, whose confirmation opens in the row. Pressing Allow again while it
	is open nudges it, and each recorded choice is announced once core has
	recorded it, as contract 1's row does (RIGHT-04, LAW-04).

	@internal
-->
<script lang="ts">
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';
	import type {
		SurfaceSource,
		SurfaceState,
	} from '@inth/sdk/ui/utils/envelope-controller';
	import {
		envelopePanel,
		pressPanelRight,
	} from '@inth/sdk/ui/utils/envelope-primitives';
	import type {
		PanelRight,
		PanelText,
	} from '@inth/sdk/ui/utils/envelope-primitives';

	import type { SessionSurface } from '../../session-binding';
	import RightsRowView from './rights-row-view.svelte';
	import { rightsRowTestIds } from './rights-row.model';
	import type { RightsRowSurface, RightsRowText } from './rights-row.model';
	import { useSurfaceSession } from './use-surface-session.svelte';

	let {
		surface,
		state: heldState,
		testIdPrefix,
		idPrefix,
		source,
		noStyle = false,
		themeKey,
		onRecorded,
	}: {
		surface: SessionSurface;
		/** The state to draw: the prompt's held one while it leaves, else the live one. */
		state?: SurfaceState;
		testIdPrefix: RightsRowSurface;
		idPrefix: string;
		/** Records under this source; settings record `dialog`. */
		source?: SurfaceSource;
		noStyle?: boolean;
		themeKey?: AllThemeKeys;
		/** Called once a press recorded, for the dialog's "Saved" cue. */
		onRecorded?: () => void;
	} = $props();

	const layer = useSurfaceSession();
	const shown = $derived(heldState ?? surface.state);
	const panel = $derived(
		envelopePanel(
			shown,
			testIdPrefix === 'consent-banner' ? 'banner' : 'dialog'
		)
	);
	const copy = $derived(panel.copy);
	const rowText = (text: PanelText | null): RightsRowText | null =>
		text ? { dir: text.dir, lang: text.lang, text: text.text } : null;
	const settingsActions = () => {
		const actions = surface.actions('dialog');
		return source ? actions.as(source) : actions;
	};
	/** Say what was recorded, and show the dialog's "Saved" cue. */
	const recorded = () => {
		layer.session.announce(surface.state.slots['announce.saved']);
		onRecorded?.();
	};
	const press = async (right: PanelRight, option: 'protect' | 'allow') => {
		const asked = right.confirming;
		const pressed = pressPanelRight(settingsActions(), right, option);
		if (pressed.outcome === 'cancel') {
			// Opt out with the question open: it stays opted out.
			surface.cancelOptBackIn();
			return;
		}
		if (pressed.outcome === 'confirm' && asked) {
			// Asked again with the question open: say it again.
			layer.session.announce(copy.confirmTitle);
		}
		// Say "saved" once core has recorded the opt-out, never for a press
		// it refused.
		if (pressed.recorded && (await pressed.recorded)) {
			recorded();
		}
	};
	const allow = async () => {
		const result = await surface.store.controller.confirmOptBackIn(
			source ?? 'dialog'
		);
		if (result.ok) {
			recorded();
		}
	};
</script>

{#each panel.rights as right (`${right.control.id}:${right.key}`)}
	<RightsRowView
		{idPrefix}
		idKey={`right-${right.key}`.replaceAll(/[^\w-]/gu, '-')}
		testIds={rightsRowTestIds(testIdPrefix, right.key)}
		title={rowText(right.title) ?? { text: '' }}
		description={rowText(right.note) ??
			rowText(right.description) ??
			(right.selected === 'protect' ? { text: shown.exercisedText } : null)}
		locked={right.locked}
		selected={right.selected}
		groupLabel={right.title.text}
		protectLabel={copy.protect}
		allowLabel={copy.allow}
		confirm={{
			allow: copy.confirmAllow,
			cancel: copy.confirmCancel,
			description: copy.confirmDescription,
			nudges: right.nudges,
			onAllow: allow,
			onCancel: () => surface.cancelOptBackIn(),
			open: right.confirming,
			title: copy.confirmTitle,
		}}
		onPress={(option) => press(right, option)}
		rowControl={{ control: right.control.id, surface }}
		rowAttributes={{ 'data-inth-control': right.control.id }}
		{themeKey}
		{noStyle}
	/>
{/each}
