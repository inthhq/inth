<script
	lang="ts"
	module
>
	export type { RightsRowSurface } from './rights-row.model';
</script>

<script lang="ts">
	/**
	 * The statutory sale row (LAW-01, RIGHT-01..06, GPC-03, GPC-04): a
	 * segmented control for selling, sharing and targeted ads, the
	 * confirmation that opting back in needs, and the GPC note. Refusing
	 * applies in one press; allowing a refusal, or any grant under opt-in,
	 * opens the confirmation in place and records nothing until the visitor
	 * confirms (LAW-02). Pressing Allow again while it is open nudges
	 * (RIGHT-04). Shared by the banner panels and the dialog.
	 *
	 * Renders nothing when the policy has no category that decides sale.
	 */
	import {
		confirmSaleRightThen,
		pressSaleRight,
		resolveSaleRight,
	} from '@inth/sdk/engine';
	import type { RightOption, SaveUISource } from '@inth/sdk/engine';
	import {
		resolvePrivacyChoicesCopy,
		resolveSaleAnnouncement,
		resolveSaleRightCopy,
	} from '@inth/sdk/surface-state';
	import type { SaleAnnouncementOutcome } from '@inth/sdk/surface-state';
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';

	import { getConsentContext } from '../../get-consent-context.svelte';
	import { rightsBundleOf } from './rights-bundle.model';
	import RightsRowView from './rights-row-view.svelte';
	import { rightsRowTestIds } from './rights-row.model';
	import type { RightsRowSurface } from './rights-row.model';
	import { useOptOutReceiptData } from './use-opt-out-receipt-data.svelte';
	import { useSurfaceSession } from './use-surface-session.svelte';

	let {
		idPrefix,
		testIdPrefix,
		business,
		uiSource,
		themeKey,
		noStyle = false,
		onRecorded,
	}: {
		/**
		 * Prefix for the row's element ids. Each layer that renders the row
		 * passes its own, so `aria-labelledby` never resolves into another
		 * layer (SR-05).
		 */
		idPrefix: string;
		/** The surface it renders on, which prefixes its test ids. */
		testIdPrefix: RightsRowSurface;
		/** The site's name for `{business}`. */
		business?: string;
		/** Surface the recorded choice is attributed to. */
		uiSource?: SaveUISource;
		/** The `theme.slots` key that styles the row. */
		themeKey?: AllThemeKeys;
		noStyle?: boolean;
		/** Called after the row recorded a choice, for the dialog's "Saved" cue. */
		onRecorded?: () => void;
	} = $props();

	const consent = getConsentContext();
	const surface = useSurfaceSession();
	const receiptData = useOptOutReceiptData();

	const snapshot = $derived(consent.snapshot);
	const translations = $derived(consent.state.copy);
	const right = $derived(resolveSaleRight(snapshot));
	const open = $derived(surface.state.confirmation?.right === 'sale');
	const nudges = $derived(open ? (surface.state.confirmation?.nudges ?? 0) : 0);
	const model = $derived(snapshot.evaluationPolicy.model);
	const bundle = $derived(rightsBundleOf(snapshot, receiptData.current));
	const copy = $derived(
		resolveSaleRightCopy(translations, {
			bundle,
			business,
			locked: right.locked,
			model,
			selected: right.selected,
			source: right.source,
		})
	);
	/** Say what was recorded, ending in "Saved." (LAW-04). */
	const recorded = function recorded(outcome: SaleAnnouncementOutcome) {
		surface.session.announce(
			resolveSaleAnnouncement(translations, { bundle, model, outcome })
		);
		onRecorded?.();
	};

	const press = function press(option: RightOption) {
		const { outcome } = pressSaleRight(consent.kernel, option, { uiSource });
		if (outcome === 'nudge') {
			surface.session.announce(resolvePrivacyChoicesCopy(translations).nudge);
		} else if (outcome === 'apply-protect') {
			recorded('protect');
		} else if (outcome === 'apply-allow') {
			recorded('allow');
		} else if (outcome === 'record-default') {
			recorded('recorded');
		}
	};

	const confirmAllow = function confirmAllow() {
		confirmSaleRightThen(consent.kernel, { translations, uiSource }, () =>
			recorded('allow')
		);
	};
</script>

{#if right.available && right.category !== null}
	<RightsRowView
		{idPrefix}
		idKey="sale"
		testIds={rightsRowTestIds(testIdPrefix, 'sale')}
		title={{ text: copy.title }}
		description={{ text: copy.description }}
		locked={right.locked}
		selected={right.selected}
		groupLabel={copy.groupLabel}
		protectLabel={copy.protect}
		allowLabel={copy.allow}
		confirm={{
			allow: copy.confirmAllow,
			cancel: copy.confirmCancel,
			description: copy.confirmDescription,
			nudges,
			onAllow: confirmAllow,
			onCancel: () => surface.session.closeConfirmation(),
			open,
			title: copy.confirmTitle,
		}}
		onPress={press}
		{themeKey}
		{noStyle}
	/>
{/if}
