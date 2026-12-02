<script lang="ts">
	import * as brandingSheet from '@inth/sdk/ui/styles/sheets/branding';
	import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
	import { BROWSER } from 'esm-env';
	import { untrack } from 'svelte';

	import { getThemeContext } from '../get-theme-context';
	import {
		ensureSurfaceStyles,
		STYLES_MARKER,
		stylesMarker,
	} from '../surface-styles';
	import type { SurfaceStyleSheet } from '../surface-styles';

	const BRANDING_SHEETS: readonly SurfaceStyleSheet[] = [
		tokensSheet,
		brandingSheet,
	];

	/**
	 * Gives a stock surface its stylesheets: inserts them in the browser
	 * before the surface's elements render, and leaves a marker in the
	 * server-rendered `<head>` that `inthHandle` turns into `<style>`
	 * elements. Renders nothing with the provider's `styles: false`; under
	 * `noStyle`, emits only the static "Consent by" tag sheets when
	 * `keepBranding` is set.
	 */
	let {
		sheets,
		noStyle = false,
		keepBranding = false,
	}: {
		sheets: readonly SurfaceStyleSheet[];
		noStyle?: boolean;
		keepBranding?: boolean;
	} = $props();

	const theme = getThemeContext();
	const activeSheets = $derived.by((): readonly SurfaceStyleSheet[] => {
		if (theme.styles === false) {
			return [];
		}
		if (!noStyle && !theme.noStyle) {
			return sheets;
		}
		return keepBranding ? BRANDING_SHEETS : [];
	});

	// The script runs before the surface's elements are created, so they
	// are styled on their first frame. Once: the inserted sheets stay.
	if (BROWSER) {
		untrack(() => {
			if (activeSheets.length > 0) {
				ensureSurfaceStyles(activeSheets, theme.nonce);
			}
		});
	}
</script>

<svelte:head>
	{#if activeSheets.length > 0}
		<meta
			name={STYLES_MARKER}
			content={stylesMarker(activeSheets, theme.nonce)}
		/>
	{/if}
</svelte:head>
