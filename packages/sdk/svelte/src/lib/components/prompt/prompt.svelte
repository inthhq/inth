<script lang="ts">
	/**
	 * `ConsentBanner`: the stock consent prompt, a Card, Banner or Drawer.
	 *
	 * Driven exclusively by the policies session envelope. Renders once a first
	 * layer is owed for a non-IAB policy, keeping itself mounted after so its
	 * exit, page announcement, and focus return outlive the prompt.
	 */
	import type { LegalLinks as LegalLinksType } from '@inth/sdk/engine';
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
		hideBranding = false,
		legalLinks,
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
		/** Hide the "Consent by" tag. */
		hideBranding?: boolean;
		/**
		 * Which legal links to show: all by default, `null` for none, or the
		 * keys to show. Set the links in the provider options.
		 */
		legalLinks?: (keyof LegalLinksType)[] | null;
		/** @deprecated Ignored: the container comes from the project config. */
		container?: unknown;
		/** @deprecated Ignored: the edge style comes from the project config. */
		edgeStyle?: unknown;
		/**
		 * Block the page until the visitor makes a choice, within the policy's
		 * limits. Overrides `presentation.prompt.blockUntilChoice`.
		 */
		blockUntilChoice?: boolean;
		/** Merged into the root's `consentBanner` slot. */
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	setSessionSource('banner');
	const envelopeSurface = getSessionSurface();

	const hostBlocking = $derived(
		blockUntilChoice ?? consent.state.presentation?.prompt?.blockUntilChoice
	);

	if (envelopeSurface) {
		let applied: boolean | undefined | null = null;
		const apply = (next: boolean | undefined) => {
			if (next !== applied) {
				applied = next;
				envelopeSurface.store.controller.setPresentation({
					blockUntilChoice: next,
				});
			}
		};
		// Before the first render, so server and browser paint the same container.
		untrack(() => apply(hostBlocking));
		$effect.pre(() => {
			const next = hostBlocking;
			untrack(() => apply(next));
		});
		$effect(() => {
			const layoutProps = { container, edgeStyle };
			const textProps = {
				acceptButtonText,
				customizeButtonText,
				description,
				dismissButtonText,
				rejectButtonText,
				title,
			};
			for (const [prop, value] of Object.entries(layoutProps)) {
				if (value !== undefined) {
					ignoreHostProp('ConsentBanner', prop, 'layout');
				}
			}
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

	// Mounted once a non-IAB first layer is due, then kept.
	const due = $derived(
		Boolean(
			envelopeSurface &&
			!isSessionIAB(consent.snapshot) &&
			envelopeSurface.state.banner !== null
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
		{hideBranding}
	/>
{/if}
