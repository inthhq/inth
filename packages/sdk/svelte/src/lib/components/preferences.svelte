<script lang="ts">
	import type { AllConsentNames } from '@inth/sdk/engine';
	import {
		actionAppearanceFromTheme,
		resolveConsentPresentation,
	} from '@inth/sdk/engine';
	import { createPreferenceDraft } from '@inth/sdk/preference-draft';
	import { resolveCategoryTitle } from '@inth/sdk/surface-state';
	import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
	import managerStyles from '@inth/sdk/ui/styles/components/consent-manager';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import {
		getTextDirection,
		resolveStyles,
		toStyleAttributeValue,
	} from '@inth/sdk/ui/utils';
	import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
	import { fromAction } from 'svelte/attachments';

	import { getConsentContext, getThemeContext } from '../context.svelte';
	import { DIALOG_SHEETS } from '../dialog-sheets';
	import { PreferenceItem, Switch } from '../primitives';
	import {
		getSessionSurface,
		sessionControl,
		setSessionSource,
	} from '../session-binding';
	import ConsentButton from './action-button.svelte';
	import Branding from './branding.svelte';
	import PolicyActionsRenderer from './policy-actions-renderer.svelte';
	import SurfaceStyles from './surface-styles.svelte';
	import VendorList from './vendor-list.svelte';

	let {
		hideBranding = true,
		noStyle: localNoStyle,
		class: className,
	}: {
		hideBranding?: boolean;
		noStyle?: boolean;
		class?: string;
	} = $props();

	const consent = getConsentContext();
	// The draft ships with this widget, not with the provider; see
	// `InthProvider`. Handing it over here seeds the switches in
	// this render, server-side too.
	consent.provideDraft(createPreferenceDraft);
	const widgetId = $props.id();
	const theme = getThemeContext();
	setSessionSource('dialog');
	const surface = getSessionSurface();
	const session = $derived(surface?.state ?? null);

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);

	const translations = $derived(consent.state.copy);

	const textDirection = $derived(
		getTextDirection(consent.state.translations?.language)
	);

	const displayedConsents = $derived(
		consent.state.consentTypes.filter((ct) =>
			consent.state.consentCategories.includes(ct.name)
		)
	);

	let openItems = $state<Record<string, boolean>>({});

	const toggleConsent = function toggleConsent(name: string, checked: boolean) {
		consent.state.setSelectedConsent(name as AllConsentNames, checked);
	};

	const toggleOpenItem = function toggleOpenItem(name: string) {
		const nextOpen = !(openItems[name] ?? false);
		openItems = Object.fromEntries(
			displayedConsents.map((consentType) => [
				consentType.name,
				nextOpen && consentType.name === name,
			])
		);
	};

	const widgetRootStyle = $derived(
		resolveStyles(
			'consentWidget',
			theme.theme,
			{ baseClassName: managerStyles.manager, className },
			noStyle
		)
	);

	const footerStyle = $derived(
		resolveStyles(
			'consentWidgetFooter',
			theme.theme,
			{ baseClassName: managerStyles.footer, noStyle },
			noStyle
		)
	);

	const accordionStyle = $derived(
		resolveStyles(
			'consentWidgetAccordion',
			theme.theme,
			{ baseClassName: accordionStyles.list, noStyle },
			noStyle
		)
	);

	const toggleStyle = $derived(
		resolveStyles(
			'toggle',
			theme.theme,
			{ baseClassName: switchStyles.root, noStyle },
			noStyle
		)
	);

	const footerGroupStyle = $derived(
		resolveStyles(
			'consentWidgetFooterSubGroup',
			theme.theme,
			{ noStyle },
			noStyle
		)
	);

	const presentation = $derived(
		resolveConsentPresentation({
			actionAppearance: actionAppearanceFromTheme(theme.theme),
			policy: consent.snapshot.policyRule,
			presentation: consent.state.presentation,
			surface: 'preferences',
		})
	);
	// Contract 2: the envelope decides the actions (§4.2).
	const actionGroups = $derived(
		session?.settings?.actionGroups ?? presentation.actionGroups
	);
	const primaryActions = $derived(
		session?.settings?.primaryActions ?? presentation.primaryActions
	);
	const equalWeight = $derived(
		surface && session?.settings
			? surface.parts.equalWeight(session.settings, theme.theme)
			: undefined
	);
	const direction = $derived(presentation.direction);
	const shouldFillActions = $derived(presentation.shouldFillActions);
</script>

<!-- An envelope row (§4.2) in the category row's markup. Its note and nested
     operation, separate and step rows sit under the switch row, always
     visible, so the render check finds every control. -->
{#snippet sessionRow(row: SurfaceRowView)}
	<PreferenceItem.Root
		class={noStyle ? '' : accordionStyles.item || ''}
		noStyle
		data-testid={`consent-widget-accordion-item-${row.id}`}
	>
		<div class={noStyle ? '' : accordionStyles.triggerRow || ''}>
			<PreferenceItem.Header>
				<PreferenceItem.Title
					class={noStyle ? '' : accordionStyles.title || ''}
					lang={row.lang === session?.text.language ? undefined : row.lang}
				>
					{row.title}
				</PreferenceItem.Title>
			</PreferenceItem.Header>
			<PreferenceItem.Control
				class={noStyle ? '' : accordionStyles.control || ''}
			>
				<Switch.Root
					aria-label={row.title}
					checked={row.checked}
					onclick={() => surface?.toggle(row.id, !row.checked)}
					disabled={row.disabled}
					class={toggleStyle.className || ''}
					style={toStyleAttributeValue(toggleStyle.style)}
					data-size={noStyle ? undefined : 'small'}
					data-inth-control={row.id}
					data-testid={`consent-widget-switch-${row.id}`}
					{@attach fromAction(sessionControl, () => ({
						control: row.id,
						surface,
					}))}
				>
					<Switch.Control class={noStyle ? '' : switchStyles.track}>
						<Switch.Thumb class={noStyle ? '' : switchStyles.thumb} />
					</Switch.Control>
				</Switch.Root>
			</PreferenceItem.Control>
		</div>
		{#if row.note || row.children.length > 0}
			<div
				class={noStyle ? '' : accordionStyles.list || ''}
				data-testid={`consent-widget-nested-${row.id}`}
			>
				{#if row.note}
					<p>{row.note}</p>
				{/if}
				{#each row.children as child (child.id)}
					{@render sessionRow(child)}
				{/each}
			</div>
		{/if}
	</PreferenceItem.Root>
{/snippet}

{#snippet settingsLinks()}
	{#if surface}
		<surface.parts.Links
			{surface}
			layer="settings"
		/>
	{/if}
{/snippet}

{#if session ? session.settings !== null : consent.state.hasConsentUi}
	<SurfaceStyles sheets={DIALOG_SHEETS} />
	<div
		class={widgetRootStyle.className || ''}
		style={toStyleAttributeValue(widgetRootStyle.style)}
		dir={session ? session.text.dir : textDirection}
		lang={session?.text.language}
		data-testid="consent-widget-root"
		use:sessionControl={{ control: 'surface', surface }}
	>
		{#if consent.state.draft.isStale && !session}
			<div role="alert">
				The policy changed. Review your preferences before saving. <button
					type="button"
					onclick={() => consent.state.draft.reset()}>Review preferences</button
				>
			</div>
		{/if}
		<div
			class={accordionStyle.className || ''}
			style={toStyleAttributeValue(accordionStyle.style)}
			data-testid="consent-widget-accordion"
		>
			{#if session}
				{#each session.rowViews as row (row.id)}
					{@render sessionRow(row)}
				{/each}
			{/if}
			{#each session ? [] : displayedConsents as consentType (consentType.name)}
				{@const isOpen = openItems[consentType.name] ?? false}
				{@const isChecked =
					consent.state.selectedConsents?.[consentType.name] ??
					consent.snapshot.explicitChoice?.categories[
						consentType.name as Exclude<AllConsentNames, 'necessary'>
					]?.value ??
					false}
				{@const isDisabled =
					consentType.name === 'necessary' || (consentType.disabled ?? false)}
				{@const restricted =
					consentType.name !== 'necessary' &&
					consent.snapshot.explicitChoice?.categories[
						consentType.name as Exclude<AllConsentNames, 'necessary'>
					]?.value === true &&
					(consent.snapshot.restrictions[
						consentType.name as Exclude<AllConsentNames, 'necessary'>
					]?.length ?? 0) > 0}
				<PreferenceItem.Root
					class={noStyle ? '' : accordionStyles.item || ''}
					open={isOpen}
					noStyle
					data-testid={`consent-widget-accordion-item-${consentType.name}`}
				>
					<div class={noStyle ? '' : accordionStyles.triggerRow || ''}>
						<PreferenceItem.Trigger
							class={noStyle ? '' : accordionStyles.trigger || ''}
							onclick={() => toggleOpenItem(consentType.name)}
							data-testid={`consent-widget-accordion-trigger-${consentType.name}`}
						>
							<PreferenceItem.Leading
								class={noStyle ? '' : accordionStyles.arrow || ''}
								data-testid={`consent-widget-accordion-arrow-${consentType.name}`}
							>
								<!-- Decorative: the trigger's name is the category title and
								     `aria-expanded` carries the state. -->
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									{#if isOpen}
										<path d="M5 12h14" />
									{:else}
										<path d="M5 12h14M12 5v14" />
									{/if}
								</svg>
							</PreferenceItem.Leading>
							<PreferenceItem.Header>
								<PreferenceItem.Title
									class={noStyle ? '' : accordionStyles.title || ''}
								>
									{resolveCategoryTitle(translations, consentType.name)}
								</PreferenceItem.Title>
							</PreferenceItem.Header>
						</PreferenceItem.Trigger>

						<PreferenceItem.Control
							class={noStyle ? '' : accordionStyles.control || ''}
						>
							<Switch.Root
								aria-label={resolveCategoryTitle(
									translations,
									consentType.name
								)}
								checked={isChecked}
								aria-describedby={restricted
									? `${widgetId}-${consentType.name}-restriction`
									: undefined}
								onclick={() => toggleConsent(consentType.name, !isChecked)}
								disabled={isDisabled}
								class={toggleStyle.className || ''}
								style={toStyleAttributeValue(toggleStyle.style)}
								data-size={noStyle ? undefined : 'small'}
								data-testid={`consent-widget-switch-${consentType.name}`}
							>
								<Switch.Control class={noStyle ? '' : switchStyles.track}>
									<Switch.Thumb class={noStyle ? '' : switchStyles.thumb} />
								</Switch.Control>
							</Switch.Root>
						</PreferenceItem.Control>
					</div>

					{#if restricted}
						<p
							id={`${widgetId}-${consentType.name}-restriction`}
							class={noStyle ? '' : accordionStyles.restriction || ''}
							data-testid={`consent-widget-restriction-${consentType.name}`}
						>
							Your saved choice is restricted by the current privacy settings.
						</p>
					{/if}
					<PreferenceItem.Content
						viewportClassName={noStyle
							? undefined
							: accordionStyles.contentViewport}
						innerClassName={noStyle ? undefined : accordionStyles.contentInner}
						class={noStyle ? '' : accordionStyles.content || ''}
						data-testid={`consent-widget-accordion-content-${consentType.name}`}
					>
						{translations.consentTypes[consentType.name]?.description ??
							consentType.description ??
							''}
						<VendorList
							category={consentType.name}
							{noStyle}
						/>
					</PreferenceItem.Content>
				</PreferenceItem.Root>
			{/each}
		</div>

		<PolicyActionsRenderer
			{actionGroups}
			{primaryActions}
			{shouldFillActions}
			{direction}
			{noStyle}
			footerClassName={footerStyle.className || ''}
			footerStyle={toStyleAttributeValue(footerStyle.style)}
			footerSubGroupClassName={footerGroupStyle.className || ''}
			footerSubGroupStyle={toStyleAttributeValue(footerGroupStyle.style)}
			footerTestId="consent-widget-footer"
			footerSubGroupTestId="consent-widget-footer-sub-group"
			groupClassName={equalWeight?.groupClass}
			leading={surface ? settingsLinks : undefined}
		>
			{#snippet renderAction(action: string, isPrimary: boolean)}
				{#if action === 'reject'}
					<ConsentButton
						action="reject-consent"
						{...resolveActionAppearance(theme.theme, 'reject', isPrimary)}
						{...equalWeight?.shared('reject')}
						closeConsentBanner
						closeConsentDialog
						data-action="reject"
						data-testid="consent-widget-reject-button"
					>
						{session?.labels.reject ?? translations.common.rejectAll}
					</ConsentButton>
				{:else if action === 'accept'}
					<ConsentButton
						action="accept-consent"
						{...resolveActionAppearance(theme.theme, 'accept', isPrimary)}
						{...equalWeight?.shared('accept')}
						closeConsentBanner
						closeConsentDialog
						data-action="accept"
						data-testid="consent-widget-footer-accept-all-button"
					>
						{session?.labels.accept ?? translations.common.acceptAll}
					</ConsentButton>
				{:else if action === 'save'}
					<ConsentButton
						action="custom-consent"
						disabled={!session && consent.state.draft.isStale}
						{...resolveActionAppearance(theme.theme, 'save', isPrimary)}
						closeConsentDialog
						data-action="save"
						data-testid="consent-widget-footer-save-button"
					>
						{session?.labels.save ?? translations.common.save}
					</ConsentButton>
				{/if}
			{/snippet}
		</PolicyActionsRenderer>

		<Branding
			{hideBranding}
			{noStyle}
			surface="widget"
		/>
	</div>
{/if}
