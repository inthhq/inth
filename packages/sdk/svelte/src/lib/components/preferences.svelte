<script lang="ts">
	import { allConsentNames } from '@inth/sdk/engine';
	import type { AllConsentNames } from '@inth/sdk/engine';
	import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
	import managerStyles from '@inth/sdk/ui/styles/components/consent-manager';
	import switchStyles from '@inth/sdk/ui/styles/components/switch';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';
	import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { PreferenceItem, Switch } from '../primitives';
	import {
		getSessionSurface,
		sessionControl,
		setSessionSource,
	} from '../session-binding';
	import { WIDGET_SHEETS } from '../widget-sheets';
	import ConsentButton from './action-button.svelte';
	import Branding from './branding.svelte';
	import PolicyActionsRenderer from './policy-actions-renderer.svelte';
	import SurfaceStyles from './surface-styles.svelte';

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
	const theme = getThemeContext();
	setSessionSource('widget');
	const surface = getSessionSurface();
	const session = $derived(surface?.state ?? null);
	const uid = $props.id();
	const langOf = (lang: string | undefined) =>
		lang === undefined || lang === session?.text.language ? undefined : lang;

	const purposeKeyOf = (row: SurfaceRowView): AllConsentNames | null => {
		if (row.kind !== 'purpose-switch') {
			return null;
		}
		const name = row.id.startsWith('purpose:') ? row.id.slice(8) : row.id;
		return (allConsentNames as readonly string[]).includes(name)
			? (name as AllConsentNames)
			: null;
	};

	const orderedRows = $derived.by((): readonly SurfaceRowView[] => {
		const raw = session?.rowViews ?? [];
		if (raw.length === 0) {
			return raw;
		}
		const purposeRows: { order: number; row: SurfaceRowView }[] = [];
		const otherRows: SurfaceRowView[] = [];
		for (const row of raw) {
			const purpose = purposeKeyOf(row);
			if (purpose !== null) {
				purposeRows.push({
					order: allConsentNames.indexOf(purpose),
					row,
				});
			} else {
				otherRows.push(row);
			}
		}
		purposeRows.sort((a, b) => a.order - b.order);
		const sortedPurposes = purposeRows.map((entry) => entry.row);
		const hasNecessary = sortedPurposes.some(
			(row) => purposeKeyOf(row) === 'necessary'
		);
		const withNecessary: SurfaceRowView[] =
			sortedPurposes.length > 0 && !hasNecessary
				? [
						{
							checked: true,
							children: [],
							description:
								session?.text.panelOf('necessary.description')?.text ||
								consent.state.copy.consentTypes?.necessary?.description,
							descriptionLang: session?.text.language,
							disabled: true,
							id: 'necessary',
							kind: 'necessary-static',
							lang: session?.text.language ?? 'en',
							note: undefined,
							noteLang: undefined,
							title:
								session?.text.panelOf('necessary.title')?.text ||
								consent.state.copy.consentTypes?.necessary?.title ||
								'Strictly Necessary',
						},
						...sortedPurposes,
					]
				: sortedPurposes;
		return [...withNecessary, ...otherRows];
	});

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);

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

	const actionGroups = $derived(session?.settings?.actionGroups ?? []);
	const primaryActions = $derived(session?.settings?.primaryActions ?? []);
	const equalWeight = $derived(
		surface && session?.settings
			? surface.parts.equalWeight(session.settings, theme.theme)
			: undefined
	);
</script>

{#snippet sessionRow(row: SurfaceRowView)}
	{@const noteId = row.note ? `${uid}-note-${row.id}` : undefined}
	{@const isStatic = row.kind === 'necessary-static'}
	<PreferenceItem.Root
		class={noStyle ? '' : accordionStyles.item || ''}
		noStyle
		data-testid={`consent-widget-accordion-item-${row.id}`}
	>
		<div class={noStyle ? '' : accordionStyles.triggerRow || ''}>
			<PreferenceItem.Header>
				<PreferenceItem.Title
					class={noStyle ? '' : accordionStyles.title || ''}
					lang={langOf(row.lang)}
				>
					{row.title}
				</PreferenceItem.Title>
			</PreferenceItem.Header>
			<PreferenceItem.Control
				class={noStyle ? '' : accordionStyles.control || ''}
			>
				<Switch.Root
					aria-label={row.title}
					aria-describedby={noteId}
					checked={row.checked}
					onclick={() => {
						if (!isStatic) {
							surface?.actions('widget').toggle(row.id, !row.checked);
						}
					}}
					disabled={row.disabled}
					class={toggleStyle.className || ''}
					style={toStyleAttributeValue(toggleStyle.style)}
					data-size={noStyle ? undefined : 'small'}
					data-inth-control={isStatic ? undefined : row.id}
					data-testid={`consent-widget-switch-${row.id}`}
					action={isStatic
						? undefined
						: [sessionControl, { control: row.id, surface }]}
				>
					<Switch.Control class={noStyle ? '' : switchStyles.track}>
						<Switch.Thumb class={noStyle ? '' : switchStyles.thumb} />
					</Switch.Control>
				</Switch.Root>
			</PreferenceItem.Control>
		</div>
		{#if row.description || row.note || row.children.length > 0}
			<div
				class={noStyle ? '' : accordionStyles.list || ''}
				data-testid={`consent-widget-nested-${row.id}`}
			>
				{#if row.description}
					<p
						lang={langOf(row.descriptionLang)}
						data-testid={`consent-widget-description-${row.id}`}
					>
						{row.description}
					</p>
				{/if}
				{#if row.note}
					<p
						id={noteId}
						lang={langOf(row.noteLang)}
						data-testid={`consent-widget-note-${row.id}`}
					>
						{row.note}
					</p>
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
			source="widget"
		/>
	{/if}
{/snippet}

{#if session?.settings && (session.rowViews.length > 0 || session.rightEntries.length > 0)}
	<SurfaceStyles sheets={WIDGET_SHEETS} />
	<div
		class={widgetRootStyle.className || ''}
		style={toStyleAttributeValue(widgetRootStyle.style)}
		dir={session.text.dir}
		lang={session.text.language}
		data-testid="consent-widget-root"
		use:sessionControl={{ control: 'surface', surface }}
	>
		<div
			class={accordionStyle.className || ''}
			style={toStyleAttributeValue(accordionStyle.style)}
			data-testid="consent-widget-accordion"
		>
			{#each orderedRows as row (row.id)}
				{@render sessionRow(row)}
			{/each}
		</div>

		<PolicyActionsRenderer
			{actionGroups}
			{primaryActions}
			shouldFillActions={false}
			direction="row"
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
						{session.labels.reject ?? ''}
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
						{session.labels.accept ?? ''}
					</ConsentButton>
				{:else if action === 'save'}
					<ConsentButton
						action="custom-consent"
						{...resolveActionAppearance(theme.theme, 'save', isPrimary)}
						closeConsentDialog
						data-action="save"
						data-testid="consent-widget-footer-save-button"
					>
						{session.labels.save ?? ''}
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
