'use client';

import type { IABTranslations } from '@inth/sdk/engine';
import {
	applyPublisherRestrictionsToGVL,
	formatVendorMaxAge,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDialogDisplayModel,
	HeadlessIABDisplayConsentRow,
	HeadlessIABDisplayRow,
	HeadlessIABDisplayStackRow,
	HeadlessIABPreferenceTab,
	HeadlessIABProcessedVendor,
} from '@inth/sdk/iab/headless';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { useMemo, useState } from 'react';
import type { RefObject } from 'react';

import * as Switch from '~/components/shared/ui/switch';
import type { useHeadlessIABConsentUI } from '~/hooks/use-headless-iab-consent-ui';

type IABState = NonNullable<ReturnType<typeof useHeadlessIABConsentUI>['iab']>;

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

const ChevronIcon = ({
	className,
	open,
}: {
	className?: string;
	open: boolean;
}) => (
	<svg
		aria-hidden="true"
		className={className}
		data-open={open}
		fill="none"
		height="14"
		stroke="currentColor"
		strokeLinecap="round"
		strokeLinejoin="round"
		strokeWidth="2"
		viewBox="0 0 24 24"
		width="14"
	>
		<path d="m9 18 6-6-6-6" />
	</svg>
);

const ExternalLinkIcon = () => (
	<svg
		aria-hidden="true"
		fill="none"
		height="12"
		stroke="currentColor"
		strokeLinecap="round"
		strokeLinejoin="round"
		strokeWidth="2"
		viewBox="0 0 24 24"
		width="12"
	>
		<path d="M15 3h6v6" />
		<path d="M10 14 21 3" />
		<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
	</svg>
);

export const buildProcessedVendors = (
	iabState: IABState | null | undefined
): HeadlessIABProcessedVendor[] => {
	const rawGvl = iabState?.gvl;
	if (!rawGvl) {
		return [];
	}
	const gvl = applyPublisherRestrictionsToGVL(
		rawGvl,
		iabState.publisherRestrictions
	);
	const list: HeadlessIABProcessedVendor[] = [];
	for (const [idStr, v] of Object.entries(gvl.vendors)) {
		const id = Number(idStr);
		const urls = v.urls?.[0];
		list.push({
			cookieMaxAgeSeconds: v.cookieMaxAgeSeconds,
			cookieRefresh: v.cookieRefresh,
			dataDeclaration: v.dataCategories ?? [],
			dataRetention: v.dataRetention,
			deviceStorageDisclosureUrl: v.deviceStorageDisclosureUrl ?? null,
			features: v.features ?? [],
			id,
			isCustom: false,
			legIntPurposes: v.legIntPurposes ?? [],
			legitimateInterestUrl: urls?.legIntClaim,
			name: v.name,
			policyUrl: urls?.privacy ?? '',
			purposes: v.purposes ?? [],
			specialFeatures: v.specialFeatures ?? [],
			specialPurposes: v.specialPurposes ?? [],
			usesCookies: v.usesCookies,
			usesLegitimateInterest: (v.legIntPurposes?.length ?? 0) > 0,
			usesNonCookieAccess: v.usesNonCookieAccess,
		});
	}
	return list.sort((a, b) => a.name.localeCompare(b.name));
};

export const buildPurposeNames = (
	gvlPurposes: Record<string, { name: string }> | undefined
): Record<number, string> => {
	const map: Record<number, string> = {};
	if (!gvlPurposes) {
		return map;
	}
	for (const [idStr, p] of Object.entries(gvlPurposes)) {
		map[Number(idStr)] = p.name;
	}
	return map;
};

const PurposeRowTrailing = ({
	row,
	checked,
	noStyle,
	onToggleConsent,
}: {
	row: HeadlessIABDisplayRow;
	checked: boolean;
	noStyle?: boolean;
	onToggleConsent?: (next: boolean) => void;
}) => {
	if (row.locked) {
		return <span className={cx(noStyle, iabStyles.alwaysOn)}>Always on</span>;
	}
	if (row.toggle !== 'none' && row.hasConsentBasis && onToggleConsent) {
		return (
			<Switch.Root
				aria-label={row.name}
				checked={checked}
				noStyle={noStyle}
				onCheckedChange={onToggleConsent}
				size="small"
			/>
		);
	}
	return null;
};

const PurposeRow = ({
	row,
	checked,
	liAllowed,
	liChecked,
	noStyle,
	onToggleConsent,
	onToggleLI,
	iabT,
}: {
	row: HeadlessIABDisplayRow;
	checked: boolean;
	liAllowed: boolean;
	liChecked: boolean;
	noStyle?: boolean;
	onToggleConsent?: (next: boolean) => void;
	onToggleLI?: (next: boolean) => void;
	iabT: IABTranslations;
}) => {
	const [open, setOpen] = useState(false);
	const vendorCount = row.vendors.length + (row.adTechProviders?.length ?? 0);

	return (
		<div
			className={cx(noStyle, iabStyles.row)}
			data-testid={row.testId}
		>
			<div className={cx(noStyle, iabStyles.rowMain)}>
				<button
					aria-expanded={open}
					className={cx(noStyle, iabStyles.rowTrigger)}
					onClick={() => setOpen((v) => !v)}
					type="button"
				>
					<ChevronIcon
						className={cx(noStyle, iabStyles.chevron)}
						open={open}
					/>
					<span className={cx(noStyle, iabStyles.rowMeta)}>
						<span className={cx(noStyle, iabStyles.rowTitle)}>{row.name}</span>
						{vendorCount > 0 ? (
							<span className={cx(noStyle, iabStyles.rowSub)}>
								{vendorCount} {vendorCount === 1 ? 'partner' : 'partners'}
								{liAllowed
									? ` · ${iabT.preferenceCenter.purposeItem.legitimateInterest}`
									: ''}
							</span>
						) : null}
					</span>
				</button>
				<PurposeRowTrailing
					checked={checked}
					noStyle={noStyle}
					onToggleConsent={onToggleConsent}
					row={row}
				/>
			</div>

			<div
				className={cx(noStyle, iabStyles.details)}
				data-open={open}
			>
				<div className={cx(noStyle, iabStyles.detailsInner)}>
					<div className={cx(noStyle, iabStyles.detailsBody)}>
						{row.description ? (
							<p className={cx(noStyle, iabStyles.detailsCopy)}>
								{row.description}
							</p>
						) : null}
						{liAllowed && onToggleLI ? (
							<div className={cx(noStyle, iabStyles.liRow)}>
								<span className={cx(noStyle, iabStyles.liLabel)}>
									<span>
										{iabT.preferenceCenter.purposeItem.legitimateInterest}
									</span>
									<span className={cx(noStyle, iabStyles.liHint)}>
										{liChecked
											? iabT.preferenceCenter.purposeItem.rightToObject
											: iabT.preferenceCenter.purposeItem.objected}
									</span>
								</span>
								<Switch.Root
									aria-label={`${row.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`}
									checked={liChecked}
									noStyle={noStyle}
									onCheckedChange={onToggleLI}
									size="small"
								/>
							</div>
						) : null}
						{row.illustrations && row.illustrations.length > 0 ? (
							<ul className={cx(noStyle, iabStyles.purposeSubList)}>
								{row.illustrations.map((ex, i) => (
									<li key={i}>{ex}</li>
								))}
							</ul>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
};

const StackRow = ({
	stack,
	iabState,
	iabT,
	noStyle,
}: {
	stack: HeadlessIABDisplayStackRow;
	iabState: IABState;
	iabT: IABTranslations;
	noStyle?: boolean;
}) => {
	const [open, setOpen] = useState(false);

	const enabledCount = stack.purposes.filter(
		(p) => iabState.purposeConsents[p.id] ?? false
	).length;
	const allEnabled =
		stack.purposes.length > 0 && enabledCount === stack.purposes.length;

	const toggleStack = (next: boolean) => {
		for (const p of stack.purposes) {
			iabState.setPurposeConsent(p.id, next);
		}
	};

	const hasConsentBasis = stack.purposes.some((p) => p.hasConsentBasis);

	return (
		<div
			className={cx(noStyle, iabStyles.row)}
			data-testid={stack.testId}
		>
			<div className={cx(noStyle, iabStyles.rowMain)}>
				<button
					aria-expanded={open}
					className={cx(noStyle, iabStyles.rowTrigger)}
					onClick={() => setOpen((v) => !v)}
					type="button"
				>
					<ChevronIcon
						className={cx(noStyle, iabStyles.chevron)}
						open={open}
					/>
					<span className={cx(noStyle, iabStyles.rowMeta)}>
						<span className={cx(noStyle, iabStyles.rowTitle)}>
							{stack.name}
						</span>
						<span className={cx(noStyle, iabStyles.rowSub)}>
							{stack.purposes.length} purposes · {enabledCount} on
						</span>
					</span>
				</button>
				{hasConsentBasis ? (
					<Switch.Root
						aria-label={stack.name}
						checked={allEnabled}
						noStyle={noStyle}
						onCheckedChange={toggleStack}
						size="small"
					/>
				) : null}
			</div>

			<div
				className={cx(noStyle, iabStyles.details)}
				data-open={open}
			>
				<div className={cx(noStyle, iabStyles.detailsInner)}>
					<div className={cx(noStyle, iabStyles.detailsBody)}>
						{stack.description ? (
							<p className={cx(noStyle, iabStyles.detailsCopy)}>
								{stack.description}
							</p>
						) : null}
						<div className={cx(noStyle, iabStyles.nestedList)}>
							{stack.purposes.map((p) => {
								const checked = iabState.purposeConsents[p.id] ?? false;
								const hasLI = p.vendors.some((v) => v.usesLegitimateInterest);
								const liAllowed =
									iabState.purposeLegitimateInterests[p.id] ?? true;
								return (
									<div
										className={cx(noStyle, iabStyles.nestedRow)}
										data-testid={p.testId}
										key={p.id}
									>
										<span className={cx(noStyle, iabStyles.rowMeta)}>
											<span className={cx(noStyle, iabStyles.rowTitle)}>
												{p.name}
											</span>
											{hasLI ? (
												<span className={cx(noStyle, iabStyles.rowSub)}>
													{liAllowed
														? iabT.preferenceCenter.purposeItem
																.legitimateInterest
														: iabT.preferenceCenter.purposeItem.objected}
												</span>
											) : null}
										</span>
										{p.hasConsentBasis ? (
											<Switch.Root
												aria-label={p.name}
												checked={checked}
												noStyle={noStyle}
												onCheckedChange={(next) =>
													iabState.setPurposeConsent(p.id, next)
												}
												size="small"
											/>
										) : null}
									</div>
								);
							})}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

const ConsentRowItem = ({
	row,
	iabState,
	iabT,
	noStyle,
}: {
	row: HeadlessIABDisplayConsentRow;
	iabState: IABState;
	iabT: IABTranslations;
	noStyle?: boolean;
}) => {
	if (row.kind === 'stack') {
		return (
			<StackRow
				iabState={iabState}
				iabT={iabT}
				noStyle={noStyle}
				stack={row}
			/>
		);
	}
	if (row.kind === 'special-feature') {
		return (
			<PurposeRow
				checked={iabState.specialFeatureOptIns[row.id] ?? false}
				iabT={iabT}
				liAllowed={false}
				liChecked={false}
				noStyle={noStyle}
				onToggleConsent={(next) =>
					iabState.setSpecialFeatureOptIn(row.id, next)
				}
				row={row}
			/>
		);
	}
	const hasLI = row.vendors.some((v) => v.usesLegitimateInterest);
	const liChecked = iabState.purposeLegitimateInterests[row.id] ?? true;
	return (
		<PurposeRow
			checked={iabState.purposeConsents[row.id] ?? false}
			iabT={iabT}
			liAllowed={hasLI}
			liChecked={liChecked}
			noStyle={noStyle}
			onToggleConsent={(next) => iabState.setPurposeConsent(row.id, next)}
			onToggleLI={
				hasLI
					? (next) => iabState.setPurposeLegitimateInterest(row.id, next)
					: undefined
			}
			row={row}
		/>
	);
};

const PurposesTabPanel = ({
	displayModel,
	iabState,
	iabT,
	noStyle,
}: {
	displayModel: HeadlessIABDialogDisplayModel;
	iabState: IABState;
	iabT: IABTranslations;
	noStyle?: boolean;
}) => {
	const [essentialOpen, setEssentialOpen] = useState(false);
	const [featuresOpen, setFeaturesOpen] = useState(false);

	return (
		<div
			className={cx(noStyle, iabStyles.sectionStack)}
			role="tabpanel"
		>
			<div className={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
				{displayModel.consentRows.map((row) => (
					<ConsentRowItem
						iabState={iabState}
						iabT={iabT}
						key={row.testId}
						noStyle={noStyle}
						row={row}
					/>
				))}
			</div>

			{displayModel.essentialRows.length > 0 ? (
				<div className={cx(noStyle, iabStyles.secondarySection)}>
					<button
						aria-expanded={essentialOpen}
						className={cx(noStyle, iabStyles.secondaryTrigger)}
						onClick={() => setEssentialOpen((v) => !v)}
						type="button"
					>
						<span>
							{iabT.preferenceCenter.specialPurposes?.title ??
								'Essential functions'}{' '}
							({displayModel.essentialRows.length}) · Always on
						</span>
						<ChevronIcon
							className={cx(noStyle, iabStyles.chevron)}
							open={essentialOpen}
						/>
					</button>
					{essentialOpen ? (
						<div className={cx(noStyle, iabStyles.secondaryBody)}>
							{displayModel.essentialRows.map((row) => (
								<PurposeRow
									checked
									iabT={iabT}
									key={row.testId}
									liAllowed={false}
									liChecked={false}
									noStyle={noStyle}
									row={row}
								/>
							))}
						</div>
					) : null}
				</div>
			) : null}

			{displayModel.featureRows.length > 0 ? (
				<div className={cx(noStyle, iabStyles.secondarySection)}>
					<button
						aria-expanded={featuresOpen}
						className={cx(noStyle, iabStyles.secondaryTrigger)}
						onClick={() => setFeaturesOpen((v) => !v)}
						type="button"
					>
						<span>
							{iabT.preferenceCenter.features?.title ?? 'Technical features'} (
							{displayModel.featureRows.length})
						</span>
						<ChevronIcon
							className={cx(noStyle, iabStyles.chevron)}
							open={featuresOpen}
						/>
					</button>
					{featuresOpen ? (
						<div className={cx(noStyle, iabStyles.secondaryBody)}>
							{displayModel.featuresStandardText ? (
								<p className={cx(noStyle, iabStyles.featuresCopy)}>
									{displayModel.featuresStandardText}
								</p>
							) : null}
							{displayModel.featureRows.map((row) => (
								<PurposeRow
									checked={false}
									iabT={iabT}
									key={row.testId}
									liAllowed={false}
									liChecked={false}
									noStyle={noStyle}
									row={row}
								/>
							))}
						</div>
					) : null}
				</div>
			) : null}
		</div>
	);
};

const VendorItemRow = ({
	vendor,
	iabState,
	iabT,
	noStyle,
	purposeNames,
}: {
	vendor: HeadlessIABProcessedVendor;
	iabState: IABState;
	iabT: IABTranslations;
	noStyle?: boolean;
	purposeNames: Record<number, string>;
}) => {
	const [open, setOpen] = useState(false);
	const key = String(vendor.id);
	const consented = iabState.vendorConsents[key] ?? false;
	const hasConsent = vendor.purposes.length > 0;
	const hasLI = vendor.legIntPurposes.length > 0;
	const liAllowed = iabState.vendorLegitimateInterests[key] ?? true;

	const maxAge = formatVendorMaxAge(
		vendor.cookieMaxAgeSeconds,
		vendor.cookieRefresh,
		iabT.preferenceCenter.vendorList
	);

	return (
		<div
			className={cx(noStyle, iabStyles.row)}
			data-testid={`iab-vendor-${vendor.id}`}
		>
			<div className={cx(noStyle, iabStyles.rowMain)}>
				<button
					aria-expanded={open}
					className={cx(noStyle, iabStyles.rowTrigger)}
					onClick={() => setOpen((v) => !v)}
					type="button"
				>
					<ChevronIcon
						className={cx(noStyle, iabStyles.chevron)}
						open={open}
					/>
					<span className={cx(noStyle, iabStyles.rowMeta)}>
						<span className={cx(noStyle, iabStyles.rowTitle)}>
							{vendor.name}
						</span>
						<span className={cx(noStyle, iabStyles.rowSub)}>
							{vendor.purposes.length} consent
							{hasLI ? ` · ${vendor.legIntPurposes.length} LI` : ''}
						</span>
					</span>
				</button>
				{hasConsent ? (
					<Switch.Root
						aria-label={vendor.name}
						checked={consented}
						noStyle={noStyle}
						onCheckedChange={(next) =>
							iabState.setVendorConsent(vendor.id, next)
						}
						size="small"
					/>
				) : null}
			</div>

			<div
				className={cx(noStyle, iabStyles.details)}
				data-open={open}
			>
				<div className={cx(noStyle, iabStyles.detailsInner)}>
					<div className={cx(noStyle, iabStyles.detailsBody)}>
						<div className={cx(noStyle, iabStyles.pills)}>
							{vendor.usesCookies ? (
								<span className={cx(noStyle, iabStyles.pill)}>
									{iabT.preferenceCenter.vendorList.usesCookies}
								</span>
							) : null}
							{vendor.usesNonCookieAccess ? (
								<span className={cx(noStyle, iabStyles.pill)}>
									{iabT.preferenceCenter.vendorList.nonCookieAccess}
								</span>
							) : null}
							{maxAge ? (
								<span className={cx(noStyle, iabStyles.pill)}>
									{iabT.preferenceCenter.vendorList.maxAge}: {maxAge}
								</span>
							) : null}
						</div>

						{vendor.policyUrl ? (
							<a
								className={cx(noStyle, iabStyles.vendorLink)}
								href={vendor.policyUrl}
								rel="noopener noreferrer"
								target="_blank"
							>
								<span>{iabT.preferenceCenter.vendorList.privacyPolicy}</span>
								<ExternalLinkIcon />
							</a>
						) : null}

						{hasLI ? (
							<div className={cx(noStyle, iabStyles.liRow)}>
								<span className={cx(noStyle, iabStyles.liLabel)}>
									<span>
										{iabT.preferenceCenter.purposeItem.legitimateInterest}
									</span>
									<span className={cx(noStyle, iabStyles.liHint)}>
										{liAllowed
											? iabT.preferenceCenter.purposeItem.rightToObject
											: iabT.preferenceCenter.purposeItem.objected}
									</span>
								</span>
								<Switch.Root
									aria-label={`${vendor.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`}
									checked={liAllowed}
									noStyle={noStyle}
									onCheckedChange={(next) =>
										iabState.setVendorLegitimateInterest(vendor.id, next)
									}
									size="small"
								/>
							</div>
						) : null}

						{vendor.purposes.length > 0 ? (
							<div>
								<p className={cx(noStyle, iabStyles.sectionLabel)}>
									{iabT.preferenceCenter.vendorList.purposes}
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{vendor.purposes.map((pid) => (
										<li key={pid}>{purposeNames[pid] ?? `Purpose ${pid}`}</li>
									))}
								</ul>
							</div>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
};

const VendorsTabPanel = ({
	vendors,
	iabState,
	iabT,
	noStyle,
	purposeNames,
}: {
	vendors: readonly HeadlessIABProcessedVendor[];
	iabState: IABState;
	iabT: IABTranslations;
	noStyle?: boolean;
	purposeNames: Record<number, string>;
}) => {
	const [query, setQuery] = useState('');
	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) {
			return vendors;
		}
		return vendors.filter((v) => v.name.toLowerCase().includes(q));
	}, [query, vendors]);

	return (
		<div role="tabpanel">
			<div className={cx(noStyle, iabStyles.searchRow)}>
				<input
					aria-label={iabT.preferenceCenter.vendorList.search}
					className={cx(noStyle, iabStyles.searchInput)}
					onChange={(e) => setQuery(e.target.value)}
					placeholder={iabT.preferenceCenter.vendorList.search}
					type="search"
					value={query}
				/>
				<span className={cx(noStyle, iabStyles.searchCount)}>
					{filtered.length}/{vendors.length}
				</span>
			</div>
			<div className={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
				{filtered.length === 0 ? (
					<p className={cx(noStyle, iabStyles.emptyState)}>
						No matching partners
					</p>
				) : (
					filtered.map((vendor) => (
						<VendorItemRow
							iabState={iabState}
							iabT={iabT}
							key={vendor.id}
							noStyle={noStyle}
							purposeNames={purposeNames}
							vendor={vendor}
						/>
					))
				)}
			</div>
		</div>
	);
};

export interface IABFoldingTabsBodyProps {
	activeTab: HeadlessIABPreferenceTab;
	displayModel: HeadlessIABDialogDisplayModel;
	gutterClassName?: string;
	iabState: IABState;
	iabT: IABTranslations;
	noStyle?: boolean;
	onSelectTab: (tab: HeadlessIABPreferenceTab) => void;
	purposeNames: Record<number, string>;
	scrollRef: RefObject<HTMLDivElement | null>;
	vendors: readonly HeadlessIABProcessedVendor[];
}

export const IABFoldingTabsBody = ({
	activeTab,
	displayModel,
	gutterClassName,
	iabState,
	iabT,
	noStyle,
	onSelectTab,
	purposeNames,
	scrollRef,
	vendors,
}: IABFoldingTabsBodyProps) => (
	<>
		<div className={cx(noStyle, gutterClassName, iabStyles.tabBarWrap)}>
			<div
				aria-label={iabT.preferenceCenter.title}
				className={cx(noStyle, iabStyles.tabBar)}
				role="tablist"
			>
				<button
					aria-selected={activeTab === 'purposes'}
					className={cx(noStyle, iabStyles.tab)}
					data-testid="iab-folding-tab-purposes"
					onClick={() => onSelectTab('purposes')}
					role="tab"
					type="button"
				>
					<span>{iabT.preferenceCenter.tabs.purposes}</span>
					<span className={cx(noStyle, iabStyles.tabCount)}>
						({displayModel.purposeTabCount})
					</span>
				</button>
				<button
					aria-selected={activeTab === 'vendors'}
					className={cx(noStyle, iabStyles.tab)}
					data-testid="iab-folding-tab-vendors"
					onClick={() => onSelectTab('vendors')}
					role="tab"
					type="button"
				>
					<span>{iabT.preferenceCenter.tabs.vendors}</span>
					<span className={cx(noStyle, iabStyles.tabCount)}>
						({vendors.length})
					</span>
				</button>
			</div>
		</div>

		<div
			className={cx(noStyle, expandStyles.scroll)}
			ref={scrollRef}
		>
			{activeTab === 'purposes' ? (
				<PurposesTabPanel
					displayModel={displayModel}
					iabState={iabState}
					iabT={iabT}
					noStyle={noStyle}
				/>
			) : (
				<VendorsTabPanel
					iabState={iabState}
					iabT={iabT}
					noStyle={noStyle}
					purposeNames={purposeNames}
					vendors={vendors}
				/>
			)}
		</div>
	</>
);
