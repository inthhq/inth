<!--
	@component
	Contract 2: the envelope's settings rows as the Privacy Choices category
	group (impl/sdk.md §4.2), drawn by contract 1's view: the always-on row,
	each purpose switch with its operation, separate and step switches in
	its vendor table, then the objection switches. Edits stage in the
	controller's draft until Save; objection and step switches press at
	once. A first-layer objection delivers its objection route once visible
	(§4.6).

	@internal
-->
<script lang="ts">
	import styles from '@inth/sdk/ui/styles/components/consent-dialog';
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';
	import type {
		SurfaceSource,
		SurfaceState,
	} from '@inth/sdk/ui/utils/envelope-controller';
	import { envelopePanel } from '@inth/sdk/ui/utils/envelope-primitives';
	import type { PanelText } from '@inth/sdk/ui/utils/envelope-primitives';
	import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';

	import type { SessionSurface } from '../../session-binding';
	import CategoryGroupView from './category-group-view.svelte';
	import type {
		CategoryGroupCopy,
		CategoryGroupSurface,
		CategoryRowModel,
		RowText,
		VendorMode,
	} from './category-group.model';
	import { cx } from './surface-parts.model';

	let {
		surface,
		state: heldState,
		testIdPrefix,
		idPrefix,
		source,
		noStyle = false,
		stale = false,
		vendors,
		only,
		onOpenVendors,
		themeKey,
		vendorTableThemeKey,
	}: {
		surface: SessionSurface;
		/** The state to draw: the prompt's held one while it leaves, else the live one. */
		state?: SurfaceState;
		/** The surface whose test ids and look the group takes. */
		testIdPrefix: CategoryGroupSurface;
		/** Prefix for element ids inside the group. */
		idPrefix: string;
		/** Records under this source; settings record `dialog`. */
		source?: SurfaceSource;
		noStyle?: boolean;
		/** Show the note core's refusal of a stale view leaves above the group. */
		stale?: boolean;
		vendors?: VendorMode;
		/** Show only this category (its `PanelCategory.key`), as a vendor sheet does. */
		only?: string;
		onOpenVendors?: (category: string, opener: string) => void;
		themeKey?: AllThemeKeys;
		vendorTableThemeKey?: AllThemeKeys;
	} = $props();

	const shown = $derived(heldState ?? surface.state);
	const panel = $derived(
		envelopePanel(
			shown,
			testIdPrefix === 'consent-banner' ? 'banner' : 'dialog'
		)
	);
	const rowText = (text: PanelText | null): RowText | null =>
		text ? { dir: text.dir, lang: text.lang, text: text.text } : null;
	const settingsActions = () => {
		const actions = surface.actions('dialog');
		return source ? actions.as(source) : actions;
	};
	// A first-layer objection presses on the banner's own view.
	const firstLayer = $derived(
		new Set(
			panel.firstLayerObjections.flatMap((c) =>
				c.control ? [c.control.id] : []
			)
		)
	);
	const toggle = (control: string, on: boolean) => {
		if (firstLayer.has(control)) {
			void shown.banner?.actions.press(control, { value: on });
		} else {
			settingsActions().toggle(control, on);
		}
	};
	const copy: CategoryGroupCopy = $derived({
		alwaysOn: panel.copy.alwaysOn,
		vendors: panel.copy.vendors,
	});
	const rows: readonly CategoryRowModel[] = $derived(
		(only === undefined
			? panel.categories
			: panel.categories.filter((c) => c.key === only)
		).map((category): CategoryRowModel => {
			const id = category.control?.id;
			const carrier: CarrierId | undefined =
				id !== undefined && firstLayer.has(id) ? `objection:${id}` : undefined;
			return {
				alwaysOn: category.alwaysOn,
				checked: category.checked,
				description: rowText(category.description),
				disabled: category.disabled,
				key: category.key,
				note: rowText(category.note),
				onToggle: (on) => {
					if (id !== undefined) {
						toggle(id, on);
					}
				},
				switchAttributes:
					id === undefined
						? undefined
						: { 'data-inth-carrier': carrier, 'data-inth-control': id },
				switchControl:
					id === undefined ? undefined : { carrier, control: id, surface },
				title: rowText(category.title) ?? { text: '' },
				titleText: category.title.text,
				vendors: category.vendors.map((vendor) => ({
					checked: vendor.checked,
					description: vendor.purpose?.text,
					descriptionLang: vendor.purpose?.lang,
					disabled: vendor.disabled,
					id: vendor.key,
					name: rowText(vendor.name) ?? { text: '' },
					onToggle: (on: boolean) => toggle(vendor.control.id, on),
					privacyPolicyUrl: vendor.policyUrl,
					switchAttributes: { 'data-inth-control': vendor.control.id },
					switchControl: { control: vendor.control.id, surface },
					toggleable: true,
				})),
			};
		})
	);
</script>

{#if stale && shown.staleNote}
	<output
		class={cx(noStyle, styles.note)}
		data-testid={testIdPrefix === 'consent-banner'
			? 'consent-banner-stale'
			: 'consent-dialog-stale'}
	>
		{shown.staleNote}
	</output>
{/if}
{#if rows.length > 0}
	<CategoryGroupView
		{rows}
		{idPrefix}
		{testIdPrefix}
		{copy}
		{noStyle}
		{vendors}
		{onOpenVendors}
		{themeKey}
		{vendorTableThemeKey}
	/>
{/if}
