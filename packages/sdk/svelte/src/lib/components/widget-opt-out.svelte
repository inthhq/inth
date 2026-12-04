<!--
	The widget's "Do Not Sell or Share" block, as React's `ConsentWidgetOptOut`.
	Under an opt-out policy it offers a one-step opt-out and, once one is held,
	its status, receipt and an "Opt back in…" link, unless GPC holds it.

	California rules state: "A notification or tool regarding cookies, such as
	a cookie banner or cookie controls, is not by itself an acceptable method
	for submitting requests to opt-out of sale/sharing ... An acceptable method
	for submitting requests to opt-out of sale/sharing must address the sale
	and sharing of personal information." (11 CCR §7026(a)(4)).

	Under any other policy it shows only the status line of a held opt-out.
-->
<script lang="ts">
	import { optInConsentSurface } from '@inth/sdk/surface-actions';
	import {
		resolveOptOutBlockHeading,
		resolveOptOutCopy,
		resolveOptOutReceiptSentence,
	} from '@inth/sdk/surface-state';
	import buttonStyles from '@inth/sdk/ui/styles/components/button';
	import managerStyles from '@inth/sdk/ui/styles/components/consent-manager';
	import optOutConfirmationStyles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import OptOutReceiptDetails from './confirmation/opt-out-receipt-details.svelte';

	const { noStyle: localNoStyle }: { noStyle?: boolean } = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const headingId = $props.id();

	const noStyle = $derived(Boolean(localNoStyle ?? theme.noStyle));
	const translations = $derived(consent.state.copy);
	const optOutState = $derived(consent.state.optOutState);
	const copy = $derived(resolveOptOutCopy(translations));
	const heading = $derived(
		resolveOptOutBlockHeading(
			translations,
			optOutState,
			consent.state.presentation?.optOutLink
		)
	);
	const receiptSentence = $derived(
		resolveOptOutReceiptSentence(translations, optOutState)
	);
	const statusText = $derived(
		optOutState.via === 'signal' ? copy.statusSignal : copy.statusRequest
	);

	const blockStyle = $derived(
		resolveStyles(
			'consentWidgetOptOut',
			theme.theme,
			{ baseClassName: managerStyles.optOut, noStyle },
			noStyle
		)
	);
	const statusStyle = $derived(
		resolveStyles(
			'consentWidgetOptOutStatus',
			theme.theme,
			{ baseClassName: managerStyles.optOutStatus, noStyle },
			noStyle
		)
	);
	const buttonStyle = $derived(
		resolveStyles(
			'buttonPrimary',
			theme.theme,
			{ baseClassName: buttonStyles.button, noStyle },
			noStyle
		)
	);
</script>

{#snippet status()}
	{#if optOutState.honored}
		<p
			class={statusStyle.className || undefined}
			style={toStyleAttributeValue(statusStyle.style)}
			data-testid="consent-widget-opt-out-status"
			role="status"
		>
			{statusText}
		</p>
	{/if}
{/snippet}

{#if optOutState.available}
	<section
		aria-labelledby={headingId}
		class={blockStyle.className || undefined}
		style={toStyleAttributeValue(blockStyle.style)}
		data-testid="consent-widget-opt-out"
	>
		<h3
			id={headingId}
			class={noStyle ? undefined : managerStyles.optOutHeading}
			data-testid="consent-widget-opt-out-heading"
		>
			{heading}
		</h3>
		{#if optOutState.honored}
			{@render status()}
			<p
				class={noStyle ? undefined : optOutConfirmationStyles.description}
				data-testid="consent-widget-opt-out-description"
			>
				{receiptSentence}
			</p>
			<OptOutReceiptDetails
				{noStyle}
				testId="consent-widget-opt-out-receipt"
				recordedAtTestId="consent-widget-opt-out-recorded-at"
				referenceTestId="consent-widget-opt-out-reference"
			/>
			{#if optOutState.lock !== 'gpc-active'}
				<button
					type="button"
					class={noStyle ? undefined : managerStyles.optInLink}
					data-testid="consent-widget-opt-in-link"
					onclick={() => {
						optInConsentSurface(consent.kernel, { uiSource: 'widget' });
					}}
				>
					{copy.optInLink}
				</button>
			{/if}
		{:else}
			<p
				class={noStyle ? undefined : managerStyles.optOutDescription}
				data-testid="consent-widget-opt-out-description"
			>
				{copy.notOptedOut}
			</p>
			<div class={noStyle ? undefined : managerStyles.optOutActions}>
				<button
					type="button"
					class={buttonStyle.className || undefined}
					style={toStyleAttributeValue(buttonStyle.style)}
					data-mode={noStyle ? undefined : 'filled'}
					data-size={noStyle ? undefined : 'small'}
					data-variant={noStyle ? undefined : 'primary'}
					data-testid="consent-widget-opt-out-button"
					onclick={() => {
						void consent.state.requestOptOut({ uiSource: 'widget' });
					}}
				>
					{copy.action}
				</button>
			</div>
		{/if}
	</section>
{:else}
	{@render status()}
{/if}
