<script lang="ts">
	/**
	 * `ConsentBanner`: the stock consent prompt, a Card, Banner or Drawer.
	 *
	 * Driven exclusively by the policies session envelope. Renders once a first
	 * layer is owed for a non-IAB policy, keeping itself mounted after so its
	 * exit, page announcement, and focus return outlive the prompt.
	 */
	import type { LegalLinks as LegalLinksType } from '@inth/sdk/engine';
	import { showConsentSurface } from '@inth/sdk/surface-actions';
	import { untrack } from 'svelte';

	import {
		getConsentContext,
		isSessionIAB,
	} from '../../get-consent-context.svelte';
	import { getThemeContext } from '../../get-theme-context';
	import { getSessionSurface, setSessionSource } from '../../session-binding';
	import { useOptOutConfirmationState } from '../confirmation/use-opt-out-confirmation-state.svelte';
	import Surface from './surface.svelte';

	let {
		noStyle: localNoStyle,
		disableAnimation: localDisableAnimation,
		legalLinks,
		showPrompt = true,
		class: className,
	}: {
		/** Remove the stock styles. Defaults to the provider's `noStyle`. */
		noStyle?: boolean;
		/** Skip the enter and exit animations. Defaults to the provider's. */
		disableAnimation?: boolean;
		/**
		 * Which legal links to show: all by default, `null` for none, or the
		 * keys to show. Set the links in the provider options.
		 */
		legalLinks?: (keyof LegalLinksType)[] | null;
		/**
		 * Show the first layer when the policy owes a choice. Set `false` when
		 * your own headless prompt asks first: the banner then shows only when a
		 * link, the trigger, a ConsentGate or `setActiveUI('dialog')` reopens it.
		 * @default true
		 */
		showPrompt?: boolean;
		/** Merged into the root's `consentBanner` slot. */
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	setSessionSource('banner');
	const envelopeSurface = getSessionSurface();

	// The banner confirms an opt-out in its settings, as the dialog did: the
	// opt-out confirmation (after a revocation reload, or from a one-click
	// opt-out link) reopens the banner. A standalone `OptOutConfirmation` the
	// host mounted still shows it itself.
	const confirmation = useOptOutConfirmationState(() => consent.kernel);
	const adoptConfirmation = $derived(
		confirmation.open && !confirmation.hasStandaloneHost
	);
	$effect(() => {
		if (adoptConfirmation) {
			const { kernel } = consent;
			untrack(() => {
				showConsentSurface(kernel, 'dialog');
			});
		}
	});

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);
	const disableAnimation = $derived(
		localDisableAnimation ?? theme.disableAnimation ?? false
	);

	// Mounted once a non-IAB first layer is due, or an opener asks for settings
	// (which a returning visitor who owes nothing can do too), then kept so
	// exit, page announcement, and focus return outlive the prompt.
	const due = $derived(
		Boolean(
			envelopeSurface &&
			!isSessionIAB(consent.snapshot) &&
			(envelopeSurface.state.banner !== null ||
				(consent.snapshot.activeUI === 'dialog' &&
					envelopeSurface.state.settings !== null &&
					(envelopeSurface.state.settings.orderedActions.length > 0 ||
						envelopeSurface.state.rowViews.length > 0 ||
						envelopeSurface.state.rightEntries.length > 0)))
		)
	);
	let owed = $state(untrack(() => due));
	$effect.pre(() => {
		if (due) {
			owed = true;
		}
	});
	const resolvedContainer = $derived(envelopeSurface?.state.layout ?? null);
</script>

{#if owed && resolvedContainer}
	<Surface
		container={resolvedContainer}
		class={className}
		{noStyle}
		{disableAnimation}
		{legalLinks}
		{showPrompt}
	/>
{/if}
