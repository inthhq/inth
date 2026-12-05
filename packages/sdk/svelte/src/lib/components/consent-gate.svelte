<script lang="ts">
	import type { AllConsentNames, HasTarget } from '@inth/sdk/engine';
	import styles from '@inth/sdk/ui/styles/components/consent-gate';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface } from '../session-binding';
	import { CONSENT_GATE_SHEETS } from '../surface-styles';
	import ConsentButton from './action-button.svelte';
	import SurfaceStyles from './surface-styles.svelte';

	let {
		category,
		target,
		children,
		placeholder,
		noStyle: localNoStyle,
		class: className,
	}: {
		/** Purpose name to gate on (e.g. `'measurement'`, `'marketing'`). */
		category?: AllConsentNames;
		/** Explicit session gate target (`{ purpose }`, `{ service }`, `{ operation }`). */
		target?: HasTarget;
		children?: Snippet;
		placeholder?: Snippet;
		noStyle?: boolean;
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);
	const surface = getSessionSurface();
	const gateTarget = $derived(target ?? category);
	const hasConsent = $derived.by(() => {
		if (gateTarget === undefined) {
			return false;
		}
		return surface ? surface.has(gateTarget) : consent.state.has(gateTarget);
	});

	$effect(() => {
		if (category) {
			consent.kernel.set.registerConsentCategories([category]);
		}
	});

	const translations = $derived(consent.state.copy);
	const categoryLabel = $derived(
		category
			? (translations.consentTypes?.[category]?.title ?? (category as string))
			: 'required'
	);
	const policyBlocked = $derived.by(() => {
		if (!category || category === 'necessary') {
			return false;
		}
		void surface?.state;
		const sessionGates = (
			surface?.session as
				| {
						readonly gates?: ReadonlyMap<
							string,
							{ readonly reasons?: readonly { readonly kind: string }[] }
						>;
				  }
				| undefined
		)?.gates;
		const gate =
			sessionGates?.get(`purpose:${category}`) ??
			consent.state.gates?.get(`purpose:${category}`);
		return (
			gate?.reasons?.some((reason) => reason.kind === 'prohibited') === true
		);
	});
	const gateTitle = $derived.by(() => {
		if (policyBlocked) {
			return (
				translations.consentGate?.policyBlocked ??
				"This content is unavailable under your region's consent policy."
			);
		}
		return (
			translations.consentGate?.title ??
			'Accept {category} consent to view this content.'
		).replace('{category}', categoryLabel);
	});
	const gateActionButton = $derived(
		(
			translations.consentGate?.actionButton ?? 'Enable {category} consent'
		).replace('{category}', categoryLabel)
	);

	const placeholderStyle = $derived(
		resolveStyles(
			'consentGate',
			theme.theme,
			{ baseClassName: styles.placeholder, noStyle },
			noStyle
		)
	);
	const titleStyle = $derived(
		resolveStyles(
			'consentGateTitle',
			theme.theme,
			{ baseClassName: styles.title, noStyle },
			noStyle
		)
	);
	const buttonStyle = $derived(
		resolveStyles('consentGateButton', theme.theme, { noStyle }, noStyle)
	);
	const buttonStyleAttribute = $derived(
		toStyleAttributeValue({
			...resolveStyles('buttonPrimary', theme.theme, { noStyle }, noStyle)
				.style,
			...buttonStyle.style,
		})
	);

	let isMounted = $state(false);
	let isReady = $state(false);

	onMount(() => {
		isMounted = true;
		requestAnimationFrame(() => {
			isReady = true;
		});
	});
</script>

<div class={className}>
	{#if !isMounted || !isReady}
		<!-- Prevent FOUC: show nothing until ready -->
	{:else if hasConsent}
		{#if children}
			{@render children()}
		{/if}
	{:else if placeholder}
		{@render placeholder()}
	{:else}
		<SurfaceStyles
			sheets={CONSENT_GATE_SHEETS}
			{noStyle}
		/>
		<div
			class={placeholderStyle.className || ''}
			style={toStyleAttributeValue(placeholderStyle.style)}
			data-testid="consent-gate-placeholder"
		>
			<div
				class={titleStyle.className || ''}
				style={toStyleAttributeValue(titleStyle.style)}
				data-testid="consent-gate-title"
			>
				{gateTitle}
			</div>
			{#if !policyBlocked}
				<ConsentButton
					action="open-consent-dialog"
					variant="primary"
					mode="stroke"
					size="small"
					{noStyle}
					class={buttonStyle.className}
					style={buttonStyleAttribute}
					data-testid="consent-gate-button"
				>
					{gateActionButton}
				</ConsentButton>
			{/if}
		</div>
	{/if}
</div>
