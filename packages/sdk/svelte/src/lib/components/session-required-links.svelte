<!--
	@component
	Bridges the policies session store with the provider's active UI state
	(opening/closing settings, following the envelope's first-layer banner)
	and injects the shared session stylesheet (`.inth-equal-weight`,
	`.inth-opt-out-icon`).

	@internal
-->
<script lang="ts">
	import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
	import { untrack } from 'svelte';

	import {
		getConsentContext,
		isSessionIAB,
	} from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { sessionSurface } from '../session-binding';
	import type { SessionStore } from '../session-binding';

	let { store }: { store: SessionStore } = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const surface = $derived(sessionSurface(store));
	untrack(() => {
		store.host = {
			closeSettings: () => consent.state.setActiveUI('none'),
			openSettings: () => consent.state.setActiveUI('dialog'),
		};
	});

	// Opening settings loads the wording formatter (§2.5); leaving them by
	// any way but Save drops the draft (§3.4: nothing is recorded).
	let settingsOpen = false;
	$effect(() => {
		const open = consent.state.activeUI === 'dialog';
		if (open) {
			untrack(() => store.controller.settingsOpened());
		} else if (settingsOpen) {
			untrack(() =>
				store.controller.closeSettings({
					closeSettings: () => undefined,
					openSettings: () => undefined,
				})
			);
		}
		settingsOpen = open;
	});

	// The kernel's surface follows the envelope's banner: open while a first
	// layer waits for an answer, none once it is answered. The prompt's
	// in-place options and Escape run on the kernel's surface session, which
	// only expands a banner the kernel shows; a contract-1 rule (an opt-out
	// region's, say) must not decide that. It follows before the page
	// updates, so a press as soon as the banner shows already expands, and
	// again whenever the kernel settles its own surface (its rule resolving
	// after mount).
	const bannerOpen = $derived(surface.state.banner !== null);
	$effect.pre(() => {
		void bannerOpen;
		const { kernel } = consent;
		const follow = () => {
			const snap = kernel.getSnapshot();
			if (isSessionIAB(snap)) {
				return;
			}
			const open = store.controller.getState().banner !== null;
			const shown = snap.activeUI ?? 'none';
			if (open && shown === 'none') {
				kernel.set.activeUI('banner');
			} else if (!open && shown === 'banner') {
				kernel.set.activeUI('none');
			}
		};
		untrack(follow);
		return kernel.subscribe(() => untrack(follow));
	});

	const styleMarkup = $derived(
		`<style${
			theme.nonce ? ` nonce="${theme.nonce.replaceAll('"', '&quot;')}"` : ''
		}>${SESSION_CSS}</${'style'}>`
	);
</script>

{@html styleMarkup}
