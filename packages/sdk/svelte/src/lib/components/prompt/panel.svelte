<script lang="ts">
	/**
	 * The options the consent prompt shows in place (BNR-14, BNR-15):
	 * the session envelope's rights rows and category group with vendor tables.
	 *
	 * Banner panels always use accordions, never sheets (PERM-01). Loaded on
	 * Customize, or at once by a side Drawer, with the stylesheets they need.
	 */
	import * as dialog from '@inth/sdk/ui/styles/sheets/dialog';
	import * as expand from '@inth/sdk/ui/styles/sheets/expand';
	import type {
		SurfaceSource,
		SurfaceState,
	} from '@inth/sdk/ui/utils/envelope-controller';
	import { onMount } from 'svelte';

	import { getSessionSurface } from '../../session-binding';
	import type { SurfaceStyleSheet } from '../../surface-styles';
	import SurfaceStyles from '../surface-styles.svelte';

	/** The options' rules: the in-place panel, then the dialog's rows over it. */
	const PANEL_SHEETS: readonly SurfaceStyleSheet[] = [expand, dialog];

	let {
		idPrefix,
		sessionState,
		source = 'banner',
		noStyle = false,
		onReady,
	}: {
		/** Prefix for element ids inside the panel (SR-05). */
		idPrefix: string;
		/**
		 * The state the prompt renders, held while it leaves, so the options
		 * do not redraw on the way out.
		 */
		sessionState?: SurfaceState;
		/** Records under this source; reopened settings record `dialog`. */
		source?: SurfaceSource;
		noStyle?: boolean;
		/** Called once the options render, so the prompt can focus the first one. */
		onReady?: () => void;
	} = $props();

	const envelopeSurface = getSessionSurface();

	onMount(() => {
		onReady?.();
	});
</script>

<SurfaceStyles
	sheets={PANEL_SHEETS}
	{noStyle}
/>

{#if envelopeSurface}
	<envelopeSurface.parts.RightsRows
		surface={envelopeSurface}
		state={sessionState}
		testIdPrefix="consent-banner"
		{idPrefix}
		{source}
		themeKey="consentBannerRightsRow"
		{noStyle}
	/>
	<envelopeSurface.parts.CategoryGroup
		surface={envelopeSurface}
		state={sessionState}
		testIdPrefix="consent-banner"
		{idPrefix}
		{source}
		{noStyle}
		stale
	/>
{/if}
