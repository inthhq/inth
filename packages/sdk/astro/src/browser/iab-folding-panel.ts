/**
 * Lazy native Astro TCF 2.4 preference centre rendered directly into the
 * folding `<IABConsentBanner />` expand panel via `@inth/sdk/iab/headless`.
 *
 * Loaded only when the visitor clicks Customize, clicks the partners link, or
 * reopens preferences (`openDialog('iab')`) — zero framework islands required.
 *
 * @internal
 */

import { resolveIABCopy } from '@inth/sdk/engine';
import type {
	ConsentSnapshot,
	GlobalVendorList,
	IABTranslations,
	KernelIABState,
	NonIABVendor,
} from '@inth/sdk/engine';
import {
	applyPublisherRestrictionsToGVL,
	countIABPartners,
	formatIABConsentStorage,
	formatVendorMaxAge,
	isLegitimateInterestAllowed,
	mapCustomVendor,
	mapGvlVendor,
	permittedLegitimateInterestPurposes,
	resolveIABDialogDisplayModel,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDisplayRow,
	HeadlessIABProcessedVendor,
} from '@inth/sdk/iab/headless';
import type { ConsentRuntimeIABHandle } from '@inth/sdk/runtime';
import { attachScrollFades } from '@inth/sdk/ui/primitives/surface';
import type { ScrollFades } from '@inth/sdk/ui/primitives/surface';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget';

import { insertSheets } from '../parts/insert-sheets';
import { createElement } from './create-element';

export interface AstroIABFoldingPanel {
	selectTab: (tab: 'purposes' | 'vendors') => void;
	sync: () => void;
	destroy: () => void;
}

export interface MountIABFoldingPanelOptions {
	container: HTMLElement;
	handle: ConsentRuntimeIABHandle;
	getSnapshot: () => ConsentSnapshot;
	initialTab: 'purposes' | 'vendors';
	gutterClass?: string;
	noStyle?: boolean;
	inlineStyles?: boolean;
	nonce?: string;
}

const duration = (value: number | null | undefined): number | undefined =>
	typeof value === 'number' && Number.isFinite(value) && value >= 0
		? value
		: undefined;

const appendVendorStorageDisclosures = function appendVendorStorageDisclosures(
	content: DocumentFragment,
	row: HeadlessIABProcessedVendor,
	vl: IABTranslations['preferenceCenter']['vendorList'],
	standardRetention: number | undefined
): void {
	if (row.usesCookies) {
		content.append(createElement('p', {}, [vl.usesCookies]));
	}
	const maxAge = formatVendorMaxAge(
		row.cookieMaxAgeSeconds,
		row.cookieRefresh,
		vl
	);
	if (maxAge) {
		content.append(createElement('p', {}, [maxAge]));
	}
	if (row.usesNonCookieAccess) {
		content.append(createElement('p', {}, [vl.nonCookieAccess]));
	}
	if (standardRetention !== undefined) {
		content.append(
			createElement('p', {}, [
				vl.retention.replace('{days}', String(standardRetention)),
			])
		);
	}
};

type ClassHelper = (...names: (string | undefined)[]) => string | undefined;

const renderVendorDisclosures = function renderVendorDisclosures(
	vendor: GlobalVendorList['vendors'][number] | NonIABVendor,
	gvl: GlobalVendorList | null | undefined,
	t: IABTranslations,
	language: string,
	cls: ClassHelper
): DocumentFragment {
	const content = document.createDocumentFragment();
	const vl = t.preferenceCenter.vendorList;
	const custom = 'privacyPolicyUrl' in vendor;
	const row: HeadlessIABProcessedVendor = custom
		? mapCustomVendor(vendor)
		: mapGvlVendor(vendor.id, vendor, language);
	const standardRetention = duration(
		custom ? vendor.dataRetentionDays : row.dataRetention?.stdRetention
	);
	const retention = row.dataRetention;

	const addLink = (href: string | null | undefined, label: string): void => {
		if (!href) {
			return;
		}
		content.append(
			createElement('p', {}, [
				createElement(
					'a',
					{
						class: cls(iabStyles.vendorLink),
						href,
						rel: 'noopener noreferrer',
						target: '_blank',
					},
					[label]
				),
			])
		);
	};
	addLink(row.policyUrl, vl.privacyPolicy);
	addLink(row.legitimateInterestUrl, vl.legitimateInterest);
	addLink(row.deviceStorageDisclosureUrl, vl.storageDisclosure);

	type NamedItems = Record<number, { name: string; description?: string }>;
	const addGroup = (
		title: string,
		ids: number[],
		names: NamedItems | undefined,
		retentionById?: Record<number, number>,
		fallbackRetention?: number
	): void => {
		if (!ids.length) {
			return;
		}
		const items = ids.map((id) => {
			const item = names?.[id];
			const days = duration(retentionById?.[id]) ?? fallbackRetention;
			const children: (Node | string)[] = [
				createElement('span', {}, [item?.name ?? String(id)]),
			];
			if (item?.description) {
				children.push(createElement('p', {}, [item.description]));
			}
			if (days !== undefined) {
				children.push(
					createElement('p', {}, [
						(vl.retainedDays ?? vl.retention).replace('{days}', String(days)),
					])
				);
			}
			return createElement('li', {}, children);
		});
		content.append(
			createElement('h3', { class: cls(iabStyles.sectionLabel) }, [title]),
			createElement('ul', { class: cls(iabStyles.purposeSubList) }, items)
		);
	};

	addGroup(
		vl.purposes,
		row.purposes,
		gvl?.purposes,
		retention?.purposes,
		standardRetention
	);
	addGroup(
		vl.legitimateInterest,
		row.legIntPurposes,
		gvl?.purposes,
		retention?.purposes,
		standardRetention
	);
	addGroup(
		vl.specialPurposes,
		row.specialPurposes,
		gvl?.specialPurposes,
		retention?.specialPurposes,
		standardRetention
	);
	addGroup(vl.features, row.features, gvl?.features);
	if (row.features.length) {
		content.append(
			createElement(
				'p',
				{ 'data-testid': 'iab-vendor-features-standard-text' },
				[
					gvl?.standardTexts?.features ||
						t.preferenceCenter.features?.description ||
						'',
				]
			)
		);
	}
	addGroup(vl.specialFeatures, row.specialFeatures, gvl?.specialFeatures);
	addGroup(vl.dataCategories, row.dataDeclaration ?? [], gvl?.dataCategories);

	appendVendorStorageDisclosures(content, row, vl, standardRetention);
	return content;
};

const resolveGutterClass = function resolveGutterClass(
	container: HTMLElement,
	explicit: string | undefined
): string | undefined {
	return (
		explicit ?? (container.getAttribute('data-inth-iab-gutter') || undefined)
	);
};

const createMorePartnersButton = function createMorePartnersButton(
	cls: ClassHelper,
	noStyle: boolean,
	label: string
): HTMLElement {
	const attrs: Record<string, string | undefined> = {
		class: cls(buttonStyles.button),
		type: 'button',
	};
	if (!noStyle) {
		attrs['data-mode'] = 'stroke';
		attrs['data-size'] = 'small';
		attrs['data-variant'] = 'neutral';
	}
	return createElement('button', attrs, [label]);
};

/**
 * Mount the native vanilla TCF 2.4 preference centre inside the folding
 * banner's expand inner container.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Full TCF 2.4 Purposes and Vendors preference panel.
export const mountIABFoldingPanel = function mountIABFoldingPanel(
	options: MountIABFoldingPanelOptions
): AstroIABFoldingPanel {
	const {
		container,
		handle,
		getSnapshot,
		initialTab,
		gutterClass: explicitGutterClass,
		noStyle = false,
		inlineStyles = true,
		nonce,
	} = options;
	const gutterClass = resolveGutterClass(container, explicitGutterClass);

	if (inlineStyles && !noStyle) {
		insertSheets([expandSheet, widgetSheet], nonce);
	}

	const cls: ClassHelper = (...names) =>
		noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

	let selectedVendorId: number | string | null = null;
	const vendorNav = {
		select: (_vendorId: number | string): void => {
			// Wired after the vendor list and tab controls initialize.
		},
	};

	const stateOf = (): Readonly<KernelIABState> | null =>
		handle.getState?.() ?? null;
	const snapshot = getSnapshot();
	const language =
		(snapshot.wording as { language?: string } | null | undefined)?.language ??
		snapshot.overrides.language ??
		snapshot.translations?.language ??
		'en';
	const t = resolveIABCopy(snapshot.translations?.translations);
	const initialState = stateOf();
	const initialModel = resolveIABDialogDisplayModel(initialState);

	const updates: (() => void)[] = [];
	const purposeUpdates: (() => void)[] = [];
	let collect = updates;

	const purposes = createElement('div', {
		'aria-labelledby': 'inth-iab-purposes-tab',
		class: cls(iabStyles.sectionStack),
		id: 'inth-iab-purposes',
		role: 'tabpanel',
	});
	const vendors = createElement('div', {
		'aria-labelledby': 'inth-iab-vendors-tab',
		id: 'inth-iab-vendors',
		role: 'tabpanel',
	});

	const makeToggle = (
		label: string,
		testId: string,
		read: () => boolean,
		write: (value: boolean) => void,
		subject: string,
		isMixed?: () => boolean
	): HTMLElement => {
		const button = createElement(
			'button',
			{
				'aria-label': `${subject}: ${label}`,
				class: cls(switchStyles.root),
				'data-inth-iab-toggle': '',
				'data-testid': testId,
				id: testId,
				role: isMixed ? 'checkbox' : 'switch',
				type: 'button',
			},
			[
				createElement('span', { class: cls(switchStyles.track) }, [
					createElement('span', { class: cls(switchStyles.thumb) }),
				]),
			]
		);
		button.addEventListener('click', () => {
			write(!read());
		});
		const partial = createElement(
			'span',
			{ 'aria-hidden': 'true', class: cls(iabStyles.alwaysOn) },
			['−']
		);
		const update = (): void => {
			const checked = read();
			const mixed = isMixed?.() ?? false;
			partial.hidden = !mixed;
			button.setAttribute('aria-checked', mixed ? 'mixed' : String(checked));
			button.setAttribute('data-state', checked ? 'checked' : 'unchecked');
		};
		collect.push(update);
		update();
		return createElement('div', { class: cls(iabStyles.liRow) }, [
			createElement('label', { class: cls(iabStyles.liLabel), for: testId }, [
				label,
			]),
			...(isMixed ? [partial] : []),
			button,
		]);
	};

	const readConsent = (row: HeadlessIABDisplayRow): boolean => {
		const s = stateOf();
		return Boolean(
			row.toggle === 'special-feature'
				? s?.specialFeatureOptIns[row.id]
				: s?.purposeConsents[row.id]
		);
	};

	const writeConsent = (row: HeadlessIABDisplayRow, value: boolean): void => {
		if (row.locked) {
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
				Boolean(stateOf()?.vendorConsents[String(vendor.id)]) !== value
			) {
				handle.setVendorConsent(vendor.id, value);
			}
		}
	};

	const renderPurpose = (row: HeadlessIABDisplayRow): HTMLElement => {
		const details = createElement(
			'details',
			{
				class: cls(iabStyles.row),
				'data-inth-iab-disclosure': '',
				'data-testid': row.testId,
			},
			[
				createElement('summary', {}, [
					createElement(
						'span',
						{ 'aria-hidden': 'true', 'data-inth-iab-chevron': '' },
						['›']
					),
					createElement('span', { class: cls(iabStyles.rowTitle) }, [row.name]),
				]),
			]
		);
		const body = createElement('div', { class: cls(iabStyles.detailsBody) }, [
			createElement('p', { class: cls(iabStyles.detailsCopy) }, [
				row.description,
			]),
		]);
		for (const illustration of row.illustrations) {
			body.append(
				createElement('p', { class: cls(iabStyles.detailsCopy) }, [
					illustration,
				])
			);
		}
		if (row.locked) {
			body.append(
				createElement('p', { class: cls(iabStyles.alwaysOn) }, [
					t.preferenceCenter.vendorList.requiredNotice,
				])
			);
		} else if (row.toggle !== 'none') {
			if (row.hasConsentBasis) {
				body.append(
					makeToggle(
						t.preferenceCenter.purposeItem.withYourPermission,
						`${row.testId}-consent`,
						() => readConsent(row),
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
					createElement('p', { class: cls(iabStyles.liHint) }, [
						t.preferenceCenter.purposeItem.rightToObject,
					]),
					makeToggle(
						t.preferenceCenter.purposeItem.legitimateInterest,
						`${row.testId}-li`,
						() => isLegitimateInterestAllowed(stateOf(), 'purpose', row.id),
						(value) => handle.setPurposeObjection(row.id, !value),
						row.name
					)
				);
			}
		}
		body.append(
			createElement('p', { class: cls(iabStyles.sectionLabel) }, [
				t.preferenceCenter.purposeItem.partners.replace(
					'{count}',
					String(countIABPartners([row]))
				),
			])
		);
		const partners = createElement('ul', {
			class: cls(iabStyles.purposeSubList),
		});
		for (const vendor of row.vendors) {
			const button = createElement(
				'button',
				{
					class: cls(iabStyles.purposeVendorLink),
					type: 'button',
				},
				[vendor.name]
			);
			button.addEventListener('click', () => {
				vendorNav.select(vendor.id);
			});
			partners.append(createElement('li', {}, [button]));
		}
		for (const provider of row.adTechProviders ?? []) {
			partners.append(createElement('li', {}, [provider.name]));
		}
		body.append(partners);
		details.append(body);
		return details;
	};

	const renderPurposes = (): void => {
		const display = resolveIABDialogDisplayModel(stateOf());
		purposes.replaceChildren();
		purposeUpdates.splice(0);
		collect = purposeUpdates;
		const consentGroup = createElement('div', {
			class: cls(expandStyles.group, iabStyles.groupReset),
		});
		for (const row of display.consentRows) {
			if (row.kind === 'stack') {
				const consentPurposes = row.purposes.filter((p) => p.hasConsentBasis);
				const stackBody = createElement(
					'div',
					{ class: cls(iabStyles.detailsBody) },
					[
						createElement('p', { class: cls(iabStyles.detailsCopy) }, [
							row.description,
						]),
					]
				);
				if (consentPurposes.length) {
					stackBody.append(
						makeToggle(
							t.preferenceCenter.purposeItem.withYourPermission,
							`${row.testId}-consent`,
							() => consentPurposes.every((p) => readConsent(p)),
							(value) => {
								for (const p of consentPurposes) {
									writeConsent(p, value);
								}
							},
							row.name,
							() =>
								consentPurposes.some((p) => readConsent(p)) &&
								!consentPurposes.every((p) => readConsent(p))
						)
					);
				}
				stackBody.append(
					createElement(
						'div',
						{ class: cls(iabStyles.nestedList) },
						row.purposes.map(renderPurpose)
					)
				);
				consentGroup.append(
					createElement(
						'details',
						{
							class: cls(iabStyles.row),
							'data-inth-iab-disclosure': '',
							'data-testid': row.testId,
						},
						[
							createElement('summary', {}, [
								createElement(
									'span',
									{ 'aria-hidden': 'true', 'data-inth-iab-chevron': '' },
									['›']
								),
								createElement('span', { class: cls(iabStyles.rowTitle) }, [
									row.name,
								]),
							]),
							stackBody,
						]
					)
				);
			} else {
				consentGroup.append(renderPurpose(row));
			}
		}
		purposes.append(consentGroup);

		if (display.essentialRows.length) {
			purposes.append(
				createElement('section', { class: cls(iabStyles.secondarySection) }, [
					createElement('h3', { class: cls(iabStyles.secondaryTrigger) }, [
						t.preferenceCenter.specialPurposes.title,
					]),
					createElement(
						'div',
						{ class: cls(iabStyles.secondaryBody) },
						display.essentialRows.map(renderPurpose)
					),
				])
			);
		}
		if (display.featureRows.length) {
			const featuresTitle =
				t.preferenceCenter.features?.title ??
				t.preferenceCenter.vendorList.features;
			purposes.append(
				createElement(
					'section',
					{
						'aria-label': featuresTitle,
						class: cls(iabStyles.secondarySection),
						'data-testid': 'iab-consent-dialog-features',
					},
					[
						createElement('h3', { class: cls(iabStyles.secondaryTrigger) }, [
							featuresTitle,
						]),
						createElement('div', { class: cls(iabStyles.secondaryBody) }, [
							createElement('p', { class: cls(iabStyles.featuresCopy) }, [
								display.featuresStandardText ??
									t.preferenceCenter.features?.description ??
									'',
							]),
							...display.featureRows.map(renderPurpose),
						]),
					]
				)
			);
		}
		const storageTemplate = t.preferenceCenter.footer?.consentStorage;
		const storageNotice = formatIABConsentStorage(
			storageTemplate,
			stateOf()?.consentMaxDays
		);
		if (storageNotice) {
			const storageEl = createElement(
				'p',
				{ class: cls(iabStyles.consentNotice) },
				[storageNotice]
			);
			purposes.append(storageEl);
			purposeUpdates.push(() => {
				const nextText = formatIABConsentStorage(
					storageTemplate,
					stateOf()?.consentMaxDays
				);
				if (nextText !== undefined && storageEl.textContent !== nextText) {
					storageEl.textContent = nextText;
				}
			});
		}
		collect = updates;
	};
	renderPurposes();

	const gvl = initialState?.gvl;
	const vendorRows = [
		...Object.values(
			gvl
				? applyPublisherRestrictionsToGVL(
						gvl,
						initialState?.publisherRestrictions
					).vendors
				: {}
		),
		...(initialState?.customVendors ?? []).map((vendor) => ({
			...vendor,
			legIntPurposes: permittedLegitimateInterestPurposes(
				vendor.legIntPurposes
			),
		})),
	];
	const list = createElement('div', {
		class: cls(expandStyles.group, iabStyles.groupReset),
	});
	const providerList = createElement('div', {
		class: cls(iabStyles.sectionStack),
	});
	let renderedProviders = initialState?.adTechProviders;

	const renderAdTechProviders = (query: string): number => {
		providerList.replaceChildren();
		renderedProviders = stateOf()?.adTechProviders;
		const shown = (renderedProviders ?? []).filter((provider) =>
			provider.name.toLocaleLowerCase().includes(query)
		);
		providerList.hidden = shown.length === 0;
		if (shown.length === 0) {
			return 0;
		}
		const { vendorList } = t.preferenceCenter;
		providerList.append(
			createElement('h3', { class: cls(iabStyles.sectionHeading) }, [
				`${vendorList.adTechProvidersHeading} (${shown.length})`,
			])
		);
		if (vendorList.adTechProvidersNotice) {
			providerList.append(
				createElement('p', { class: cls(iabStyles.detailsCopy) }, [
					vendorList.adTechProvidersNotice,
				])
			);
		}
		const group = createElement('div', {
			class: cls(expandStyles.group, iabStyles.groupReset),
		});
		for (const provider of shown) {
			const id = String(provider.id);
			group.append(
				createElement(
					'div',
					{
						class: cls(iabStyles.row),
						'data-testid': `iab-ad-tech-provider-${id}`,
					},
					[
						createElement('div', { class: cls(iabStyles.rowMain) }, [
							createElement('div', { class: cls(iabStyles.rowMeta) }, [
								createElement('span', { class: cls(iabStyles.rowTitle) }, [
									provider.name,
								]),
								createElement(
									'a',
									{
										class: cls(iabStyles.vendorLink),
										href: provider.policyUrl,
										rel: 'noopener noreferrer',
										target: '_blank',
									},
									[vendorList.privacyPolicy]
								),
							]),
							makeToggle(
								t.preferenceCenter.purposeItem.withYourPermission,
								`iab-ad-tech-provider-${id}-consent`,
								() => stateOf()?.adTechProviderConsents?.[id] === true,
								(value) =>
									handle.setAdTechProviderConsent?.(provider.id, value),
								provider.name
							),
						]),
					]
				)
			);
		}
		providerList.append(group);
		return shown.length;
	};

	const search = createElement('input', {
		'aria-label': t.preferenceCenter.vendorList.search,
		class: cls(iabStyles.searchInput),
		placeholder: t.preferenceCenter.vendorList.search,
		type: 'search',
	}) as HTMLInputElement;
	const searchRow = createElement('div', { class: cls(iabStyles.searchRow) }, [
		search,
	]);
	const clearSelectedButton = createElement(
		'button',
		{
			class: cls(iabStyles.selectedBannerClear),
			'data-testid': 'iab-selected-vendor-clear',
			type: 'button',
		},
		[t.common.clearSelection]
	);
	const selectedBanner = createElement(
		'div',
		{
			class: cls(iabStyles.selectedBanner),
			'data-testid': 'iab-selected-vendor-banner',
		},
		[
			createElement('span', {}, [t.common.showingSelectedVendor]),
			clearSelectedButton,
		]
	);
	selectedBanner.hidden = true;
	const count = createElement('p', {
		'aria-live': 'polite',
		class: cls(iabStyles.searchCount),
	});
	let limit = 50;
	let vendorUpdatesStart = updates.length;
	const more = createMorePartnersButton(
		cls,
		noStyle,
		t.preferenceCenter.vendorList.showMorePartners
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
			const custom = initialState?.customVendors.some(
				(entry) => String(entry.id) === id
			);
			const titleChildren: (Node | string)[] = [vendor.name];
			if (custom) {
				titleChildren.push(
					createElement('span', { class: cls(iabStyles.customBadge) }, [
						t.common.customPartner,
					])
				);
			}
			const details = createElement(
				'details',
				{
					class: cls(iabStyles.row),
					'data-inth-iab-disclosure': '',
					'data-testid': `iab-vendor-${id}`,
				},
				[
					createElement('summary', {}, [
						createElement(
							'span',
							{ 'aria-hidden': 'true', 'data-inth-iab-chevron': '' },
							['›']
						),
						createElement(
							'span',
							{ class: cls(iabStyles.rowTitle) },
							titleChildren
						),
					]),
				]
			) as HTMLDetailsElement;
			if (hasSelectedVendor && id === String(selectedVendorId)) {
				details.open = true;
			}
			const body = createElement('div', {
				class: cls(iabStyles.detailsBody),
				'data-inth-iab-vendor-details': '',
			});
			if (custom) {
				body.append(createElement('p', {}, [t.common.customPartner]));
			}
			if (vendor.purposes.length) {
				body.append(
					makeToggle(
						t.preferenceCenter.purposeItem.withYourPermission,
						`iab-vendor-${id}-consent`,
						() => Boolean(stateOf()?.vendorConsents[id]),
						(value) => handle.setVendorConsent(id, value),
						vendor.name
					)
				);
			}
			if (vendor.legIntPurposes?.length) {
				body.append(
					makeToggle(
						t.preferenceCenter.purposeItem.legitimateInterest,
						`iab-vendor-${id}-li`,
						() => isLegitimateInterestAllowed(stateOf(), 'vendor', id),
						(value) => handle.setVendorLegitimateInterest(id, value),
						vendor.name
					)
				);
			}
			body.append(renderVendorDisclosures(vendor, gvl, t, language, cls));
			details.append(body);
			list.append(details);
		}
		for (const update of updates) {
			update();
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
	const tabs = createElement('div', {
		'aria-label': t.preferenceCenter.title,
		class: cls(iabStyles.tabBar),
		role: 'tablist',
	});
	const purposeCountSpan = createElement(
		'span',
		{ class: cls(iabStyles.tabCount) },
		[`(${initialModel.purposeTabCount})`]
	);
	const vendorCountSpan = createElement(
		'span',
		{ class: cls(iabStyles.tabCount) },
		[`(${initialModel.vendorTabCount})`]
	);
	const purposeTab = createElement(
		'button',
		{
			'aria-controls': purposes.id,
			class: cls(iabStyles.tab),
			'data-testid': 'iab-folding-tab-purposes',
			id: 'inth-iab-purposes-tab',
			role: 'tab',
			type: 'button',
		},
		[
			createElement('span', {}, [t.preferenceCenter.tabs.purposes]),
			purposeCountSpan,
		]
	);
	const vendorTab = createElement(
		'button',
		{
			'aria-controls': vendors.id,
			class: cls(iabStyles.tab),
			'data-testid': 'iab-folding-tab-vendors',
			id: 'inth-iab-vendors-tab',
			role: 'tab',
			type: 'button',
		},
		[
			createElement('span', {}, [t.preferenceCenter.tabs.vendors]),
			vendorCountSpan,
		]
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

	const tabBarWrap = createElement(
		'div',
		{ class: cls(gutterClass, iabStyles.tabBarWrap) },
		[tabs]
	);
	const scroll = createElement(
		'div',
		{
			class: cls(expandStyles.scroll),
			'data-testid': 'iab-consent-banner-body',
			tabindex: '-1',
		},
		[purposes, vendors]
	);
	container.replaceChildren(tabBarWrap, scroll);
	selectTab(initialTab);

	const scrollFades: ScrollFades = attachScrollFades(scroll);

	return {
		destroy: () => {
			scrollFades();
			container.replaceChildren();
		},
		selectTab,
		sync: () => {
			const current = stateOf();
			if (current?.adTechProviders !== renderedProviders) {
				renderedProviders = current?.adTechProviders;
				const display = resolveIABDialogDisplayModel(current);
				purposeCountSpan.textContent = `(${display.purposeTabCount})`;
				vendorCountSpan.textContent = `(${display.vendorTabCount})`;
				renderPurposes();
				if (vendorsRendered) {
					renderVendors();
				}
			}
			for (const update of [...purposeUpdates, ...updates]) {
				update();
			}
			scrollFades.update();
		},
	};
};
