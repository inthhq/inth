import type { ConsentSnapshot } from '@inth/sdk-core';
import {
	applyPublisherRestrictionsToGVL,
	countIABPartners,
	formatIABConsentStorage,
	isLegitimateInterestAllowed,
	permittedLegitimateInterestPurposes,
	resolveIABDialogDisplayModel,
} from '@inth/sdk-iab/headless';
import type { HeadlessIABDisplayRow } from '@inth/sdk-iab/headless';

import { classes as iabClasses } from '../generated/iab-styles';
import { classes as shared } from '../generated/styles';
import { classes as expandStyles } from '../generated/ui/expand';
import { cx, h } from '../ui/h';
import { resolveCopy } from '../ui/resolve-copy';
import type { SurfaceContext } from '../ui/surface.model';
import { createVendorDisclosures } from './create-vendor-disclosures';
import { readIabState } from './iab-state-source';

/** Preference content preserves focused controls while the IAB draft changes. */
export interface IABPreferences {
	tabBarWrap: HTMLElement;
	scroll: HTMLElement;
	selectTab: (tab: 'purposes' | 'vendors') => void;
	sync: (snapshot: ConsentSnapshot) => void;
}

/**
 * Render purpose, special-feature, and vendor choices from the shared model,
 * plus the locked special purposes and the informational Features section.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Builds the tabbed TCF 2.4 preference center DOM once and syncs controls in place.
export const createIABPreferences = (
	ctx: SurfaceContext,
	initialTab: 'purposes' | 'vendors',
	gutterClassName?: string,
	moreVendorsText?: string
): IABPreferences => {
	const { client, noStyle } = ctx;
	const iabOf = (value: ConsentSnapshot) => readIabState(client, value);
	const snapshot = client.getSnapshot();
	const copy = resolveCopy(snapshot);
	const t = copy.t.iab;
	const model = resolveIABDialogDisplayModel(iabOf(snapshot));
	const styles = iabClasses.surface;
	const css = (...values: (string | undefined)[]): string =>
		noStyle ? '' : cx(...values);
	const updates: ((value: ConsentSnapshot) => void)[] = [];
	// The purposes tab is rebuilt on its own, so its controls keep their
	// own list. `collect` is the list new controls join.
	const purposeUpdates: ((value: ConsentSnapshot) => void)[] = [];
	let collect = updates;
	let selectedVendorId: number | string | null = null;
	const vendorNav = {
		select: (_vendorId: number | string): void => {
			// Wired after the vendor list and tab controls initialize.
		},
	};

	const purposes = h('div', {
		'aria-labelledby': 'inth-iab-purposes-tab',
		class: css(styles.sectionStack),
		id: 'inth-iab-purposes',
		role: 'tabpanel',
	});
	const vendors = h('div', {
		'aria-labelledby': 'inth-iab-vendors-tab',
		id: 'inth-iab-vendors',
		role: 'tabpanel',
	});

	const toggle = (
		label: string,
		testId: string,
		read: (value: ConsentSnapshot) => boolean,
		write: (value: boolean) => void,
		subject: string,
		isMixed?: (value: ConsentSnapshot) => boolean
	): HTMLElement => {
		const button = h(
			'button',
			{
				'aria-label': `${subject}: ${label}`,
				class: css(shared.switch.root),
				'data-inth-iab-toggle': '',
				'data-testid': testId,
				id: testId,
				onclick: () => write(!read(client.getSnapshot())),
				role: isMixed ? 'checkbox' : 'switch',
				type: 'button',
			},
			h(
				'span',
				{ class: css(shared.switch.track) },
				h('span', { class: css(shared.switch.thumb) })
			)
		);
		const partial = h(
			'span',
			{
				'aria-hidden': 'true',
				class: css(styles.alwaysOn),
			},
			'−'
		);
		const update = (current: ConsentSnapshot): void => {
			const checked = read(current);
			const mixed = isMixed?.(current) ?? false;
			partial.hidden = !mixed;
			button.setAttribute('aria-checked', mixed ? 'mixed' : String(checked));
			button.setAttribute('data-state', checked ? 'checked' : 'unchecked');
		};
		collect.push(update);
		update(client.getSnapshot());
		return h(
			'div',
			{ class: css(styles.liRow) },
			h('label', { class: css(styles.liLabel), for: testId }, label),
			...(isMixed ? [partial] : []),
			button
		);
	};

	const readConsent = (
		row: HeadlessIABDisplayRow,
		value: ConsentSnapshot
	): boolean => {
		const iabState = iabOf(value);
		return Boolean(
			row.toggle === 'special-feature'
				? iabState?.specialFeatureOptIns[row.id]
				: iabState?.purposeConsents[row.id]
		);
	};
	const writeConsent = (row: HeadlessIABDisplayRow, value: boolean): void => {
		const handle = client.runtime.iab;
		if (row.locked || !handle) {
			return;
		}
		if (row.toggle === 'special-feature') {
			handle.setSpecialFeatureOptIn(row.id, value);
		} else {
			handle.setPurposeConsent(row.id, value);
		}
		for (const vendor of row.vendors) {
			if (
				!vendor.usesLegitimateInterest &&
				Boolean(
					iabOf(client.getSnapshot())?.vendorConsents[String(vendor.id)]
				) !== value
			) {
				handle.setVendorConsent(vendor.id, value);
			}
		}
	};

	const renderPurpose = (row: HeadlessIABDisplayRow): HTMLElement => {
		const details = h(
			'details',
			{
				class: css(styles.row),
				'data-inth-iab-disclosure': '',
				'data-testid': row.testId,
			},
			h(
				'summary',
				{},
				h('span', { 'aria-hidden': 'true', 'data-inth-iab-chevron': '' }, '›'),
				h('span', { class: css(styles.rowTitle) }, row.name)
			)
		);
		const body = h(
			'div',
			{ class: css(styles.detailsBody) },
			h('p', { class: css(styles.detailsCopy) }, row.description)
		);
		for (const illustration of row.illustrations) {
			body.append(h('p', { class: css(styles.detailsCopy) }, illustration));
		}
		if (row.locked) {
			body.append(
				h(
					'p',
					{ class: css(styles.alwaysOn) },
					t.preferenceCenter.vendorList.requiredNotice
				)
			);
		} else if (row.toggle !== 'none') {
			// With no vendor on consent, a consent switch would look like an
			// opt-out while every vendor kept processing; the objection below is
			// the one that counts.
			if (row.hasConsentBasis) {
				body.append(
					toggle(
						t.preferenceCenter.purposeItem.withYourPermission,
						`${row.testId}-consent`,
						(value) => readConsent(row, value),
						(value) => writeConsent(row, value),
						row.name
					)
				);
			}
			if (
				row.kind === 'purpose' &&
				row.vendors.some((vendor) => vendor.usesLegitimateInterest)
			) {
				body.append(
					h(
						'p',
						{ class: css(styles.liHint) },
						t.preferenceCenter.purposeItem.rightToObject
					),
					toggle(
						t.preferenceCenter.purposeItem.legitimateInterest,
						`${row.testId}-li`,
						(value) =>
							isLegitimateInterestAllowed(iabOf(value), 'purpose', row.id),
						(value) => client.runtime.iab?.setPurposeObjection(row.id, !value),
						row.name
					)
				);
			}
		}
		body.append(
			h(
				'p',
				{ class: css(styles.sectionLabel) },
				t.preferenceCenter.purposeItem.partners.replace(
					'{count}',
					String(countIABPartners([row]))
				)
			)
		);
		const partners = h('ul', { class: css(styles.purposeSubList) });
		for (const vendor of row.vendors) {
			partners.append(
				h(
					'li',
					{},
					h(
						'button',
						{
							class: css(styles.purposeVendorLink),
							onclick: () => vendorNav.select(vendor.id),
							type: 'button',
						},
						vendor.name
					)
				)
			);
		}
		// Google ad tech providers can be the only partners of a purpose.
		for (const provider of row.adTechProviders ?? []) {
			partners.append(h('li', {}, provider.name));
		}
		body.append(partners);
		details.append(body);
		return details;
	};

	/**
	 * Which purposes offer a consent switch. Google ad tech providers add
	 * one for the purposes they need, so this changes when they land.
	 */
	const consentSwitches = (current: ConsentSnapshot): string =>
		JSON.stringify(
			resolveIABDialogDisplayModel(iabOf(current)).consentRows.map((row) =>
				row.kind === 'stack'
					? row.purposes.map((purpose) => [purpose.id, purpose.hasConsentBasis])
					: [row.id, row.hasConsentBasis]
			)
		);
	let renderedSwitches = consentSwitches(snapshot);

	const renderPurposes = (current: ConsentSnapshot): void => {
		const display = resolveIABDialogDisplayModel(iabOf(current));
		renderedSwitches = consentSwitches(current);
		purposes.replaceChildren();
		purposeUpdates.splice(0);
		collect = purposeUpdates;
		const consentGroup = h('div', {
			class: css(expandStyles.group, styles.groupReset),
		});
		for (const row of display.consentRows) {
			if (row.kind === 'stack') {
				// The stack switch covers the purposes some vendor processes on
				// consent. The others offer only their own objection control.
				const consentPurposes = row.purposes.filter(
					(purpose) => purpose.hasConsentBasis
				);
				const stackToggle = consentPurposes.length
					? [
							toggle(
								t.preferenceCenter.purposeItem.withYourPermission,
								`${row.testId}-consent`,
								(value) =>
									consentPurposes.every((purpose) =>
										readConsent(purpose, value)
									),
								(value) => {
									for (const purpose of consentPurposes) {
										writeConsent(purpose, value);
									}
								},
								row.name,
								(value) =>
									consentPurposes.some((purpose) =>
										readConsent(purpose, value)
									) &&
									!consentPurposes.every((purpose) =>
										readConsent(purpose, value)
									)
							),
						]
					: [];
				const stackBody = h(
					'div',
					{ class: css(styles.detailsBody) },
					h('p', { class: css(styles.detailsCopy) }, row.description),
					...stackToggle,
					h(
						'div',
						{ class: css(styles.nestedList) },
						...row.purposes.map(renderPurpose)
					)
				);
				consentGroup.append(
					h(
						'details',
						{
							class: css(styles.row),
							'data-inth-iab-disclosure': '',
							'data-testid': row.testId,
						},
						h(
							'summary',
							{},
							h(
								'span',
								{ 'aria-hidden': 'true', 'data-inth-iab-chevron': '' },
								'›'
							),
							h('span', { class: css(styles.rowTitle) }, row.name)
						),
						stackBody
					)
				);
			} else {
				consentGroup.append(renderPurpose(row));
			}
		}
		purposes.append(consentGroup);
		if (display.essentialRows.length) {
			purposes.append(
				h(
					'section',
					{ class: css(styles.secondarySection) },
					h(
						'h3',
						{ class: css(styles.secondaryTrigger) },
						t.preferenceCenter.specialPurposes.title
					),
					h(
						'div',
						{ class: css(styles.secondaryBody) },
						...display.essentialRows.map(renderPurpose)
					)
				)
			);
		}
		// Features are informational: TCF Policies v5.0.b forbid showing them
		// next to a control that cannot be disabled, so they get their own
		// section under the IAB standard text, and their rows carry no toggle.
		if (display.featureRows.length) {
			const featuresTitle =
				t.preferenceCenter.features?.title ??
				t.preferenceCenter.vendorList.features;
			purposes.append(
				h(
					'section',
					{
						'aria-label': featuresTitle,
						class: css(styles.secondarySection),
						'data-testid': 'iab-consent-dialog-features',
					},
					h('h3', { class: css(styles.secondaryTrigger) }, featuresTitle),
					h(
						'div',
						{ class: css(styles.secondaryBody) },
						h(
							'p',
							{ class: css(styles.featuresCopy) },
							display.featuresStandardText ??
								t.preferenceCenter.features?.description ??
								''
						),
						...display.featureRows.map(renderPurpose)
					)
				)
			);
		}
		const storageTemplate = t.preferenceCenter.footer?.consentStorage;
		const storageNotice = formatIABConsentStorage(
			storageTemplate,
			iabOf(current)?.consentMaxDays
		);
		if (storageNotice) {
			const storageEl = h(
				'p',
				{ class: css(styles.consentNotice) },
				storageNotice
			);
			purposes.append(storageEl);
			purposeUpdates.push((value) => {
				const nextText = formatIABConsentStorage(
					storageTemplate,
					iabOf(value)?.consentMaxDays
				);
				if (nextText !== undefined && storageEl.textContent !== nextText) {
					storageEl.textContent = nextText;
				}
			});
		}
		collect = updates;
	};
	renderPurposes(snapshot);

	// Declarations after publisher restrictions, so each vendor gets the
	// consent or objection control for the basis it actually uses.
	const initialIab = iabOf(snapshot);
	const gvl = initialIab?.gvl;
	const vendorRows = [
		...Object.values(
			gvl
				? applyPublisherRestrictionsToGVL(
						gvl,
						initialIab?.publisherRestrictions
					).vendors
				: {}
		),
		// A custom vendor can list consent-only purposes for legitimate
		// interest; those get neither an objection nor a disclosure.
		...(initialIab?.customVendors ?? []).map((vendor) => ({
			...vendor,
			legIntPurposes: permittedLegitimateInterestPurposes(
				vendor.legIntPurposes
			),
		})),
	];
	const list = h('div', {
		class: css(expandStyles.group, styles.groupReset),
	});
	// Google Additional Consent providers: few, outside the TCF, and listed
	// with the privacy policy the spec requires before they count as shown.
	const providerList = h('div', { class: css(styles.sectionStack) });
	// The list rendered last, so a sync can tell when another one lands.
	let renderedProviders = initialIab?.adTechProviders;

	const renderAdTechProviders = (query: string): number => {
		providerList.replaceChildren();
		renderedProviders = iabOf(client.getSnapshot())?.adTechProviders;
		const shown = (renderedProviders ?? []).filter((provider) =>
			provider.name.toLocaleLowerCase().includes(query)
		);
		providerList.hidden = shown.length === 0;
		if (shown.length === 0) {
			return 0;
		}
		const { vendorList } = t.preferenceCenter;
		providerList.append(
			h(
				'h3',
				{ class: css(styles.sectionHeading) },
				`${vendorList.adTechProvidersHeading} (${shown.length})`
			)
		);
		if (vendorList.adTechProvidersNotice) {
			providerList.append(
				h(
					'p',
					{ class: css(styles.detailsCopy) },
					vendorList.adTechProvidersNotice
				)
			);
		}
		const providerGroup = h('div', {
			class: css(expandStyles.group, styles.groupReset),
		});
		for (const provider of shown) {
			const id = String(provider.id);
			providerGroup.append(
				h(
					'div',
					{
						class: css(styles.row),
						'data-testid': `iab-ad-tech-provider-${id}`,
					},
					h(
						'div',
						{ class: css(styles.rowMain) },
						h(
							'div',
							{ class: css(styles.rowMeta) },
							h('span', { class: css(styles.rowTitle) }, provider.name),
							h(
								'a',
								{
									class: css(styles.vendorLink),
									href: provider.policyUrl,
									rel: 'noopener noreferrer',
									target: '_blank',
								},
								vendorList.privacyPolicy
							)
						),
						toggle(
							t.preferenceCenter.purposeItem.withYourPermission,
							`iab-ad-tech-provider-${id}-consent`,
							(value) => iabOf(value)?.adTechProviderConsents?.[id] === true,
							(value) =>
								client.runtime.iab?.setAdTechProviderConsent?.(
									provider.id,
									value
								),
							provider.name
						)
					)
				)
			);
		}
		providerList.append(providerGroup);
		return shown.length;
	};

	const search = h('input', {
		'aria-label': t.preferenceCenter.vendorList.search,
		class: css(styles.searchInput),
		placeholder: t.preferenceCenter.vendorList.search,
		type: 'search',
	});
	const searchRow = h('div', { class: css(styles.searchRow) }, search);
	const clearSelectedButton = h(
		'button',
		{
			class: css(styles.selectedBannerClear),
			'data-testid': 'iab-selected-vendor-clear',
			type: 'button',
		},
		t.common.clearSelection
	);
	const selectedBanner = h(
		'div',
		{
			class: css(styles.selectedBanner),
			'data-testid': 'iab-selected-vendor-banner',
		},
		h('span', {}, t.common.showingSelectedVendor),
		clearSelectedButton
	);
	selectedBanner.hidden = true;
	const count = h('p', {
		'aria-live': 'polite',
		class: css(styles.searchCount),
	});
	let limit = 50;
	let vendorUpdatesStart = updates.length;
	const more = h(
		'button',
		{
			class: css(shared.button.button),
			'data-mode': noStyle ? undefined : 'stroke',
			'data-size': noStyle ? undefined : 'small',
			'data-variant': noStyle ? undefined : 'neutral',
			type: 'button',
		},
		moreVendorsText ?? t.preferenceCenter.vendorList.showMorePartners
	);

	const renderVendors = (): void => {
		updates.splice(vendorUpdatesStart);
		list.replaceChildren();
		const hasSelectedVendor = selectedVendorId !== null;
		selectedBanner.hidden = !hasSelectedVendor;
		searchRow.hidden = hasSelectedVendor;
		const query = hasSelectedVendor
			? ''
			: search.value.trim().toLocaleLowerCase();
		const filtered = hasSelectedVendor
			? vendorRows.filter(
					(vendor) => String(vendor.id) === String(selectedVendorId)
				)
			: vendorRows.filter((vendor) =>
					vendor.name.toLocaleLowerCase().includes(query)
				);
		let providers = 0;
		if (hasSelectedVendor) {
			providerList.replaceChildren();
			providerList.hidden = true;
		} else {
			providers = renderAdTechProviders(query);
		}
		count.textContent = t.preferenceCenter.vendorList.showingCount
			.replace(
				'{filtered}',
				String(Math.min(limit, filtered.length) + providers)
			)
			.replace('{total}', String(filtered.length + providers));
		more.hidden = filtered.length <= limit;
		list.hidden = filtered.length === 0;
		for (const vendor of filtered.slice(0, limit)) {
			const id = String(vendor.id);
			const custom = initialIab?.customVendors.some(
				(entry) => String(entry.id) === id
			);
			const details = h(
				'details',
				{
					class: css(styles.row),
					'data-inth-iab-disclosure': '',
					'data-testid': `iab-vendor-${id}`,
				},
				h(
					'summary',
					{},
					h(
						'span',
						{ 'aria-hidden': 'true', 'data-inth-iab-chevron': '' },
						'›'
					),
					h(
						'span',
						{ class: css(styles.rowTitle) },
						vendor.name,
						custom
							? h(
									'span',
									{ class: css(styles.customBadge) },
									t.common.customPartner
								)
							: null
					)
				)
			);
			if (hasSelectedVendor && id === String(selectedVendorId)) {
				details.open = true;
			}
			const body = h('div', {
				class: css(styles.detailsBody),
				'data-inth-iab-vendor-details': '',
			});
			if (custom) {
				body.append(h('p', {}, t.common.customPartner));
			}
			if (vendor.purposes.length) {
				body.append(
					toggle(
						t.preferenceCenter.purposeItem.withYourPermission,
						`iab-vendor-${id}-consent`,
						(value) => Boolean(iabOf(value)?.vendorConsents[id]),
						(value) => client.runtime.iab?.setVendorConsent(id, value),
						vendor.name
					)
				);
			}
			if (vendor.legIntPurposes?.length) {
				body.append(
					toggle(
						t.preferenceCenter.purposeItem.legitimateInterest,
						`iab-vendor-${id}-li`,
						(value) => isLegitimateInterestAllowed(iabOf(value), 'vendor', id),
						(value) =>
							client.runtime.iab?.setVendorLegitimateInterest(id, value),
						vendor.name
					)
				);
			}
			body.append(createVendorDisclosures(snapshot, vendor, copy, gvl));
			details.append(body);
			list.append(details);
		}
		for (const update of updates) {
			update(client.getSnapshot());
		}
	};

	clearSelectedButton.addEventListener('click', () => {
		selectedVendorId = null;
		limit = 50;
		renderVendors();
	});
	more.addEventListener('click', () => {
		limit += 50;
		renderVendors();
	});
	search.addEventListener('input', () => {
		limit = 50;
		renderVendors();
	});
	vendors.append(selectedBanner, searchRow, count, list, more, providerList);

	let vendorsRendered = false;
	const tabs = h('div', {
		'aria-label': t.preferenceCenter.title,
		class: css(styles.tabBar),
		role: 'tablist',
	});
	const purposeCountSpan = h(
		'span',
		{ class: css(styles.tabCount) },
		`(${model.purposeTabCount})`
	);
	const vendorCountSpan = h(
		'span',
		{ class: css(styles.tabCount) },
		`(${model.vendorTabCount})`
	);
	const purposeTab = h(
		'button',
		{
			'aria-controls': purposes.id,
			class: css(styles.tab),
			'data-testid': 'iab-folding-tab-purposes',
			id: 'inth-iab-purposes-tab',
			role: 'tab',
			type: 'button',
		},
		h('span', {}, t.preferenceCenter.tabs.purposes),
		purposeCountSpan
	);
	const vendorTab = h(
		'button',
		{
			'aria-controls': vendors.id,
			class: css(styles.tab),
			'data-testid': 'iab-folding-tab-vendors',
			id: 'inth-iab-vendors-tab',
			role: 'tab',
			type: 'button',
		},
		h('span', {}, t.preferenceCenter.tabs.vendors),
		vendorCountSpan
	);

	const applyTab = (tab: 'purposes' | 'vendors'): void => {
		const showVendors = tab === 'vendors';
		if (showVendors && !vendorsRendered) {
			vendorUpdatesStart = updates.length;
			renderVendors();
			vendorsRendered = true;
		}
		purposes.hidden = showVendors;
		vendors.hidden = !showVendors;
		for (const [button, selected] of [
			[purposeTab, !showVendors],
			[vendorTab, showVendors],
		] as const) {
			button.setAttribute('aria-selected', String(selected));
			button.setAttribute('data-state', selected ? 'active' : 'inactive');
			button.tabIndex = selected ? 0 : -1;
		}
	};

	const selectTab = (tab: 'purposes' | 'vendors'): void => {
		const hadSelection = selectedVendorId !== null;
		selectedVendorId = null;
		const wasRendered = vendorsRendered;
		applyTab(tab);
		if (hadSelection && wasRendered) {
			renderVendors();
		}
	};

	vendorNav.select = (vendorId: number | string): void => {
		selectedVendorId = vendorId;
		limit = 50;
		const wasRendered = vendorsRendered;
		applyTab('vendors');
		if (wasRendered) {
			renderVendors();
		}
	};

	purposeTab.addEventListener('click', () => selectTab('purposes'));
	vendorTab.addEventListener('click', () => selectTab('vendors'));
	tabs.addEventListener('keydown', (event) => {
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
			return;
		}
		event.preventDefault();
		const showVendors =
			event.key === 'End' ||
			(event.key !== 'Home' &&
				document.activeElement !== vendorTab &&
				vendorTab.tabIndex !== 0);
		selectTab(showVendors ? 'vendors' : 'purposes');
		(showVendors ? vendorTab : purposeTab).focus();
	});
	tabs.append(purposeTab, vendorTab);

	const tabBarWrap = h(
		'div',
		{ class: css(gutterClassName, styles.tabBarWrap) },
		tabs
	);
	const scroll = h(
		'div',
		{
			class: css(expandStyles.scroll),
			'data-testid': 'iab-consent-banner-body',
			tabindex: '-1',
		},
		purposes,
		vendors
	);
	selectTab(initialTab);

	return {
		scroll,
		selectTab,
		sync: (value) => {
			const iabValue = iabOf(value);
			const providers = iabValue?.adTechProviders;
			if (providers !== renderedProviders) {
				renderedProviders = providers;
				const display = resolveIABDialogDisplayModel(iabValue);
				purposeCountSpan.textContent = `(${display.purposeTabCount})`;
				vendorCountSpan.textContent = `(${display.vendorTabCount})`;
				// Providers can add the consent switch a purpose they need
				// lacked, and without it Save could not grant them.
				if (consentSwitches(value) !== renderedSwitches) {
					renderPurposes(value);
				}
				if (vendorsRendered) {
					renderVendors();
				}
			}
			for (const update of [...purposeUpdates, ...updates]) {
				update(value);
			}
		},
		tabBarWrap,
	};
};
