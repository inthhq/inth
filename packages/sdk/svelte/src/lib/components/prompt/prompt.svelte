<script lang="ts">
	/**
	 * `ConsentBanner`: the stock consent prompt, a Card, Banner or Drawer.
	 *
	 * Driven exclusively by the policies session envelope. Renders once a first
	 * layer is owed for a non-IAB policy, keeping itself mounted after so its
	 * exit, page announcement, and focus return outlive the prompt.
	 */
	import type {
		ConsentContainer,
		ConsentEdgeStyle,
		LegalLinks as LegalLinksType,
	} from '@inth/sdk/engine';
	import { showConsentSurface } from '@inth/sdk/surface-actions';
	import { warnIgnoredPresentation } from '@inth/sdk/ui/utils/envelope-controller';
	import { untrack } from 'svelte';

	import {
		getConsentContext,
		isSessionIAB,
	} from '../../get-consent-context.svelte';
	import { getThemeContext } from '../../get-theme-context';
	import {
		getSessionSurface,
		ignoreHostProp,
		setSessionSource,
	} from '../../session-binding';
	import { useOptOutConfirmationState } from '../confirmation/use-opt-out-confirmation-state.svelte';
	import Surface from './surface.svelte';

	let {
		noStyle: localNoStyle,
		disableAnimation: localDisableAnimation,
		title,
		description,
		rejectButtonText,
		customizeButtonText,
		acceptButtonText,
		dismissButtonText,
		legalLinks,
		showPrompt = true,
		container,
		edgeStyle,
		blockUntilChoice,
		class: className,
	}: {
		/** Remove the stock styles. Defaults to the provider's `noStyle`. */
		noStyle?: boolean;
		/** Skip the enter and exit animations. Defaults to the provider's. */
		disableAnimation?: boolean;
		/** @deprecated Ignored: banner wording comes from the policy. */
		title?: string;
		/** @deprecated Ignored: banner wording comes from the policy. */
		description?: string;
		/** @deprecated Ignored: banner wording comes from the policy. */
		rejectButtonText?: string;
		/** @deprecated Ignored: banner wording comes from the policy. */
		customizeButtonText?: string;
		/** @deprecated Ignored: banner wording comes from the policy. */
		acceptButtonText?: string;
		/** @deprecated Ignored: banner wording comes from the policy. */
		dismissButtonText?: string;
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
		/** @deprecated Ignored: the container comes from the policy. */
		container?: ConsentContainer;
		/** @deprecated Ignored: the edge style comes from the policy. */
		edgeStyle?: ConsentEdgeStyle;
		/**
		 * @deprecated Ignored on the policies session: set page blocking with
		 * the policy's scroll lock, per region or as the site default.
		 */
		blockUntilChoice?: boolean;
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

	if (envelopeSurface) {
		$effect(() => {
			const promptPres = consent.hostPresentation?.prompt;
			warnIgnoredPresentation({
				blockUntilChoice: blockUntilChoice ?? promptPres?.blockUntilChoice,
				container: container ?? promptPres?.container,
				edgeStyle: edgeStyle ?? promptPres?.edgeStyle,
			});
			const textProps = {
				acceptButtonText,
				customizeButtonText,
				description,
				dismissButtonText,
				rejectButtonText,
				title,
			};
			for (const [prop, value] of Object.entries(textProps)) {
				if (value !== undefined) {
					ignoreHostProp('ConsentBanner', prop, 'text');
				}
			}
		});
	}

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
