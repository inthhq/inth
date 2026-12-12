import {
	applyPublisherRestrictionsToGVL,
	formatIABConsentStorage,
	mapCustomVendor,
	mapGvlVendor,
	resolveIABDialogDisplayModel,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDisplayConsentRow,
	HeadlessIABDisplayRow,
	HeadlessIABDisplayStackRow,
	HeadlessIABPreferenceTab,
	HeadlessIABProcessedVendor,
	HeadlessIABVendorId,
} from '@inth/sdk/iab/headless';
import {
	getRovingTabKeyResult,
	resolveTabDirection,
} from '@inth/sdk/ui/primitives/tabs';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget';
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	Match,
	onCleanup,
	Show,
	Switch,
} from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentContext } from '../../context';
import { useTranslationLanguage } from '../../hooks/use-translation-language';
import { ariaBoolean } from '../../primitives/dom-props';
import { SurfaceStyles } from '../prompt/surface-styles';
import type { SurfaceStyleSheet } from '../prompt/surface-styles';
import { useIABClasses } from './iab-classes';
import { IABPanelContext, useIABPanel } from './iab-panel-context';
import type { IABPanelValue } from './iab-panel-context';
import { ChevronIcon } from './iab-parts';
import { IABPurposeItem } from './iab-purpose-item';
import { IABConsentPurposeItem, IABStackItem } from './iab-stack-item';
import { IABVendorList } from './iab-vendor-list';
import { useIABControls } from './use-iab';
import { useIABTranslations } from './use-iab-translations';

const TABS = ['purposes', 'vendors'] as const;

/** The in-place panel, then the switch and row rules the tabs render. */
const PANEL_SHEETS: readonly SurfaceStyleSheet[] = [expandSheet, widgetSheet];

/** Props for {@link IABFoldingPanel}. */
export interface IABFoldingPanelProps {
	/** The tab the panel shows. */
	activeTab: HeadlessIABPreferenceTab;
	/** The container's own class for the tab bar's gutter. */
	gutterClass?: string;
	/** Drop the stock classes. */
	noStyle?: boolean;
	/** Called when the visitor picks a tab. */
	onSelectTab: (tab: HeadlessIABPreferenceTab) => void;
	/** Receives the scroll area, and `null` when the panel goes. */
	onScrollElement?: (element: HTMLElement | null) => void;
}

const ConsentRow: Component<{ row: HeadlessIABDisplayConsentRow }> = (
	props
) => {
	const panel = useIABPanel();
	const single = () => props.row as HeadlessIABDisplayRow;
	return (
		<Switch fallback={<IABConsentPurposeItem row={single()} />}>
			<Match when={props.row.kind === 'stack'}>
				<IABStackItem stack={props.row as HeadlessIABDisplayStackRow} />
			</Match>
			<Match when={props.row.kind === 'special-feature'}>
				<IABPurposeItem
					row={single()}
					checked={panel.state()?.specialFeatureOptIns[props.row.id] ?? false}
					hasLegitimateInterest={false}
					legitimateInterestAllowed={false}
					onToggleConsent={(next) =>
						panel.controls.setSpecialFeatureOptIn(props.row.id, next)
					}
				/>
			</Match>
		</Switch>
	);
};

const PurposesTab: Component<{
	id: string;
	labelledBy: string;
	rows: ReturnType<typeof resolveIABDialogDisplayModel>;
}> = (props) => {
	const panel = useIABPanel();
	const [essentialOpen, setEssentialOpen] = createSignal(false);
	const copy = () => panel.copy().preferenceCenter;
	const featuresTitle = () => copy().features?.title ?? 'Features';
	const featuresText = () =>
		props.rows.featuresStandardText ?? copy().features?.description;
	const consentStorage = () =>
		formatIABConsentStorage(
			copy().footer?.consentStorage,
			panel.state()?.consentMaxDays
		);

	return (
		<div
			aria-labelledby={props.labelledBy}
			class={panel.cls(iabStyles.sectionStack)}
			id={props.id}
			role="tabpanel"
		>
			<div class={panel.cls(expandStyles.group, iabStyles.groupReset)}>
				<For
					each={props.rows.consentRows}
					keyed={(row) => row.testId}
				>
					{(row) => <ConsentRow row={row()} />}
				</For>
			</div>

			<Show when={props.rows.essentialRows.length > 0}>
				<div class={panel.cls(iabStyles.secondarySection)}>
					<button
						aria-expanded={ariaBoolean(essentialOpen())}
						class={panel.cls(iabStyles.secondaryTrigger)}
						onClick={() => setEssentialOpen((value) => !value)}
						type="button"
					>
						<span>
							{`${copy().specialPurposes.title} (${
								props.rows.essentialRows.length
							}) · ${panel.copy().common.alwaysOn}`}
						</span>
						<ChevronIcon
							class={panel.cls(iabStyles.chevron)}
							open={essentialOpen()}
						/>
					</button>
					<Show when={essentialOpen()}>
						<div class={panel.cls(iabStyles.secondaryBody)}>
							<For
								each={props.rows.essentialRows}
								keyed={(row) => row.testId}
							>
								{(row) => (
									<IABPurposeItem
										row={row()}
										checked
										hasLegitimateInterest={false}
										legitimateInterestAllowed={false}
									/>
								)}
							</For>
						</div>
					</Show>
				</div>
			</Show>

			<Show when={props.rows.featureRows.length > 0}>
				<section
					aria-label={featuresTitle()}
					class={panel.cls(iabStyles.secondarySection)}
					data-testid="iab-consent-dialog-features"
				>
					<div class={panel.cls(iabStyles.secondaryTrigger)}>
						<span>{`${featuresTitle()} (${props.rows.featureRows.length})`}</span>
					</div>
					<div class={panel.cls(iabStyles.secondaryBody)}>
						<Show when={featuresText()}>
							<p class={panel.cls(iabStyles.featuresCopy)}>{featuresText()}</p>
						</Show>
						<For
							each={props.rows.featureRows}
							keyed={(row) => row.testId}
						>
							{(row) => (
								<IABPurposeItem
									row={row()}
									checked={false}
									hasLegitimateInterest={false}
									legitimateInterestAllowed={false}
								/>
							)}
						</For>
					</div>
				</section>
			</Show>

			<Show when={consentStorage()}>
				{(text) => <p class={panel.cls(iabStyles.consentNotice)}>{text()}</p>}
			</Show>
		</div>
	);
};

/**
 * The IAB TCF preference centre the banner unfolds: a Purposes tab and a
 * Vendors tab over the CMP's live selection. A switch edits the CMP at
 * once; the banner's Save button encodes what the switches left.
 *
 * It needs an `InthProvider` with `iab` set above it.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const IABFoldingPanel: Component<IABFoldingPanelProps> = (props) => {
	const context = useConsentContext();
	const controls = useIABControls();
	const copy = useIABTranslations();
	const language = useTranslationLanguage();
	const noStyle = () => props.noStyle === true;
	const classes = useIABClasses(noStyle);
	const [selectedVendorId, setSelectedVendorId] =
		createSignal<HeadlessIABVendorId | null>(null);

	// One memo per input, so a switch, which replaces the state object,
	// leaves the rows and the vendor list as they are.
	const gvl = createMemo(() => context.iabState()?.gvl ?? null);
	const customVendors = createMemo(() => context.iabState()?.customVendors);
	const publisherRestrictions = createMemo(
		() => context.iabState()?.publisherRestrictions
	);
	const adTechProviders = createMemo(() => context.iabState()?.adTechProviders);
	const isLoading = () => !gvl();

	const display = createMemo(() => {
		const list = gvl();
		return resolveIABDialogDisplayModel(
			list
				? {
						adTechProviders: adTechProviders(),
						customVendors: customVendors(),
						gvl: list,
						language: language(),
						publisherRestrictions: publisherRestrictions(),
					}
				: null
		);
	});
	const restrictedGvl = createMemo(() => {
		const list = gvl();
		return list
			? applyPublisherRestrictionsToGVL(list, publisherRestrictions())
			: null;
	});
	const vendors = createMemo<HeadlessIABProcessedVendor[]>(() => {
		const raw = gvl();
		const restricted = restrictedGvl();
		if (!(raw && restricted)) {
			return [];
		}
		const listed = new Set(Object.keys(raw.vendors));
		return [
			...Object.entries(restricted.vendors).map(([id, vendor]) =>
				mapGvlVendor(id, vendor, language())
			),
			...(customVendors() ?? [])
				.filter((vendor) => !listed.has(String(vendor.id)))
				.map((vendor) => mapCustomVendor(vendor)),
		].sort((first, second) => first.name.localeCompare(second.name));
	});
	const purposeNames = createMemo(() => {
		const names: Record<number, string> = {};
		for (const [id, purpose] of Object.entries(gvl()?.purposes ?? {})) {
			names[Number(id)] = purpose.name;
		}
		return names;
	});
	const vendorTabCount = () =>
		vendors().length + (adTechProviders()?.length ?? 0);
	const featuresStandardText = () =>
		display().featuresStandardText ??
		copy().preferenceCenter.features?.description;

	const selectTab = (tab: HeadlessIABPreferenceTab): void => {
		setSelectedVendorId(null);
		props.onSelectTab(tab);
	};
	// Leaving for the Purposes tab drops the vendor picked from it.
	createEffect(
		() => props.activeTab,
		(tab) => {
			if (tab === 'purposes') {
				setSelectedVendorId(null);
			}
		},
		{ defer: true }
	);

	const panel: IABPanelValue = {
		...classes,
		controls,
		copy,
		noStyle,
		selectVendor: (vendorId) => {
			setSelectedVendorId(vendorId);
			props.onSelectTab('vendors');
		},
		state: context.iabState,
	};

	const idPrefix = createUniqueId().replaceAll(/[^\w-]/gu, '');
	const tabId = (tab: HeadlessIABPreferenceTab) =>
		`inth-iab-${idPrefix}-tab-${tab}`;
	const panelId = (tab: HeadlessIABPreferenceTab) =>
		`inth-iab-${idPrefix}-panel-${tab}`;
	const tabElements: Partial<Record<HeadlessIABPreferenceTab, HTMLElement>> =
		{};

	const onTabKeyDown = (
		event: KeyboardEvent & { currentTarget: HTMLButtonElement },
		current: HeadlessIABPreferenceTab
	): void => {
		const next = getRovingTabKeyResult({
			currentValue: current,
			dir: resolveTabDirection(event.currentTarget),
			key: event.key,
			triggerValues: TABS,
		});
		if (!next) {
			return;
		}
		event.preventDefault();
		selectTab(next);
		tabElements[next]?.focus();
	};

	onCleanup(() => props.onScrollElement?.(null));

	const tab = (value: HeadlessIABPreferenceTab, count: () => number) => (
		<button
			aria-controls={panelId(value)}
			aria-selected={ariaBoolean(props.activeTab === value)}
			class={classes.cls(iabStyles.tab)}
			data-state={props.activeTab === value ? 'active' : 'inactive'}
			data-testid={`iab-folding-tab-${value}`}
			id={tabId(value)}
			onClick={() => selectTab(value)}
			onKeyDown={(event) => onTabKeyDown(event, value)}
			ref={(element) => {
				tabElements[value] = element;
			}}
			role="tab"
			tabindex={props.activeTab === value ? 0 : -1}
			type="button"
		>
			<span>{copy().preferenceCenter.tabs[value]}</span>
			<Show when={!isLoading()}>
				<span class={classes.cls(iabStyles.tabCount)}>{`(${count()})`}</span>
			</Show>
		</button>
	);

	return (
		<IABPanelContext value={panel}>
			<SurfaceStyles
				sheets={PANEL_SHEETS}
				noStyle={noStyle()}
			/>
			<div class={classes.cls(props.gutterClass, iabStyles.tabBarWrap)}>
				<div
					aria-label={copy().preferenceCenter.title}
					class={classes.cls(iabStyles.tabBar)}
					role="tablist"
				>
					{tab('purposes', () => display().purposeTabCount)}
					{tab('vendors', vendorTabCount)}
				</div>
			</div>

			<div
				class={classes.cls(expandStyles.scroll)}
				ref={(element) => props.onScrollElement?.(element)}
				tabindex={-1}
			>
				<Switch
					fallback={
						<IABVendorList
							id={panelId('vendors')}
							labelledBy={tabId('vendors')}
							vendors={vendors()}
							gvl={restrictedGvl()}
							featuresStandardText={featuresStandardText()}
							purposeNames={purposeNames()}
							selectedVendorId={selectedVendorId()}
							onClearSelectedVendor={() => setSelectedVendorId(null)}
						/>
					}
				>
					<Match when={isLoading()}>
						<div
							aria-labelledby={tabId(props.activeTab)}
							id={panelId(props.activeTab)}
							role="tabpanel"
						>
							<output class={classes.cls(iabStyles.loadingState)}>
								<span>{copy().common.loading}</span>
							</output>
						</div>
					</Match>
					<Match when={props.activeTab === 'purposes'}>
						<PurposesTab
							id={panelId('purposes')}
							labelledBy={tabId('purposes')}
							rows={display()}
						/>
					</Match>
				</Switch>
			</div>
		</IABPanelContext>
	);
};
