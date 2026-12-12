'use client';

import type { AdTechProvider, GlobalVendorList } from '@inth/sdk/engine';
import {
	applyPublisherRestrictionsToGVL,
	countIABPartners,
	formatIABConsentStorage,
	formatVendorMaxAge,
	formatVendorSubtitle,
	isLegitimateInterestAllowed,
	mapCustomVendor,
	mapGvlVendor,
	resolveIABDialogDisplayModel,
} from '@inth/sdk/iab/headless';
import type {
	HeadlessIABDialogDisplayModel,
	HeadlessIABDisplayConsentRow,
	HeadlessIABDisplayRow,
	HeadlessIABDisplayStackRow,
	HeadlessIABPreferenceTab,
	HeadlessIABProcessedVendor,
	HeadlessIABVendorId,
} from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import {
	getRovingTabKeyResult,
	resolveTabDirection,
} from '@inth/sdk/ui/primitives/tabs';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';

import {
	SurfaceStyles,
	useSurfaceSheetsReady,
} from '~/components/shared/surface-styles';
import type { SurfaceStyleSheet } from '~/components/shared/surface-styles';
import * as Switch from '~/components/shared/ui/switch';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import type { useHeadlessIABConsentUI } from '~/hooks/use-headless-iab-consent-ui';
import { inertProps } from '~/utils/inert-props';

type IABState = NonNullable<ReturnType<typeof useHeadlessIABConsentUI>['iab']>;

const IAB_FOLDING_SHEETS: readonly SurfaceStyleSheet[] = [
	expandSheet,
	widgetSheet,
];

const EMPTY_AD_TECH_PROVIDERS: readonly AdTechProvider[] = [];
const EMPTY_CONSENTS: Readonly<Record<string, boolean>> = {};

const cx = (noStyle: boolean | undefined, ...names: (string | undefined)[]) =>
	noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

/**
 * ` (Retained: 32d)` after a purpose a vendor keeps data for, in the
 * active language. Empty when the vendor declares no retention.
 */
const formatRetained = (iabT: ResolvedIABCopy, days: number | undefined) => {
	if (!days) {
		return '';
	}
	const { retainedDays, retention } = iabT.preferenceCenter.vendorList;
	return ` (${(retainedDays ?? retention).replace('{days}', String(days))})`;
};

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

const VendorExternalLink = ({
	href,
	label,
	noStyle,
}: {
	href: string | null | undefined;
	label: string;
	noStyle?: boolean;
}) =>
	href ? (
		<a
			className={cx(noStyle, iabStyles.vendorLink)}
			href={href}
			rel="noopener noreferrer"
			target="_blank"
		>
			<span>{label}</span>
			<ExternalLinkIcon />
		</a>
	) : null;

export const buildProcessedVendors = (
	iabState: IABState | null | undefined,
	language?: string
): HeadlessIABProcessedVendor[] => {
	const rawGvl = iabState?.gvl;
	if (!rawGvl) {
		return [];
	}
	const gvl = applyPublisherRestrictionsToGVL(
		rawGvl,
		iabState.publisherRestrictions
	);
	const gvlVendors = Object.entries(gvl.vendors).map(([id, vendor]) =>
		mapGvlVendor(id, vendor, language)
	);
	const gvlVendorIds = new Set(Object.keys(rawGvl.vendors));
	const customVendors = (iabState.nonIABVendors ?? [])
		.filter((vendor) => !gvlVendorIds.has(String(vendor.id)))
		.map((vendor) => mapCustomVendor(vendor));

	return [...gvlVendors, ...customVendors].sort((a, b) =>
		a.name.localeCompare(b.name)
	);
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
	alwaysOnLabel,
	noStyle,
	onToggleConsent,
}: {
	row: HeadlessIABDisplayRow;
	checked: boolean;
	alwaysOnLabel: string;
	noStyle?: boolean;
	onToggleConsent?: (next: boolean) => void;
}) => {
	if (row.locked) {
		return (
			<span className={cx(noStyle, iabStyles.alwaysOn)}>{alwaysOnLabel}</span>
		);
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

const PurposeVendorToggle = ({
	consented,
	iabState,
	iabT,
	isLI,
	liAllowed,
	noStyle,
	vendor,
}: {
	consented: boolean;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	isLI: boolean;
	liAllowed: boolean;
	noStyle?: boolean;
	vendor: HeadlessIABProcessedVendor;
}) =>
	isLI ? (
		<Switch.Root
			aria-label={`${vendor.name} — ${iabT.preferenceCenter.purposeItem.legitimateInterest}`}
			checked={liAllowed}
			noStyle={noStyle}
			onCheckedChange={(next) =>
				iabState.setVendorLegitimateInterest(vendor.id, next)
			}
			size="small"
		/>
	) : (
		<Switch.Root
			aria-label={vendor.name}
			checked={consented}
			noStyle={noStyle}
			onCheckedChange={(next) => iabState.setVendorConsent(vendor.id, next)}
			size="small"
		/>
	);

const PurposePartnerList = ({
	row,
	iabState,
	iabT,
	noStyle,
	onSelectVendor,
}: {
	row: HeadlessIABDisplayRow;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	noStyle?: boolean;
	onSelectVendor?: (vendorId: HeadlessIABVendorId) => void;
}) => {
	const [open, setOpen] = useState(false);
	const adTechProviders = row.adTechProviders ?? EMPTY_AD_TECH_PROVIDERS;
	const partnerCount = countIABPartners([row]);

	if (partnerCount === 0) {
		return null;
	}

	// TCF Policies v5.0.b: Features are informational and must never show controls.
	if (row.kind === 'feature') {
		return (
			<div>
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
					<span className={cx(noStyle, iabStyles.rowSub)}>
						{iabT.preferenceCenter.vendorList.iabVendorsHeading} (
						{row.vendors.length})
					</span>
				</button>
				{open ? (
					<ul className={cx(noStyle, iabStyles.purposeSubList)}>
						{row.vendors.map((vendor) => (
							<li key={vendor.id}>{vendor.name}</li>
						))}
					</ul>
				) : null}
			</div>
		);
	}

	const adTechProviderConsents =
		iabState.adTechProviderConsents ?? EMPTY_CONSENTS;

	return (
		<div>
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
				<span className={cx(noStyle, iabStyles.rowSub)}>
					{iabT.preferenceCenter.purposeItem.partnersUsingPurpose} (
					{partnerCount})
				</span>
			</button>
			{open ? (
				<div className={cx(noStyle, iabStyles.purposeVendorsList)}>
					{row.vendors.map((vendor) => {
						const vendorKey = String(vendor.id);
						const isLI = Boolean(vendor.usesLegitimateInterest);
						const liAllowed = isLegitimateInterestAllowed(
							iabState,
							'vendor',
							vendor.id
						);
						const consented = iabState.vendorConsents[vendorKey] ?? false;

						return (
							<div
								className={cx(noStyle, iabStyles.purposeVendorRow)}
								key={vendorKey}
							>
								<button
									className={cx(noStyle, iabStyles.purposeVendorLink)}
									onClick={() => onSelectVendor?.(vendor.id)}
									type="button"
								>
									<span>{vendor.name}</span>
									{vendor.isCustom ? (
										<span className={cx(noStyle, iabStyles.customBadge)}>
											{iabT.common.customPartner}
										</span>
									) : null}
									{isLI ? (
										<span className={cx(noStyle, iabStyles.customBadge)}>
											{iabT.preferenceCenter.purposeItem.legitimateInterest}
										</span>
									) : null}
								</button>
								{row.locked ? null : (
									<PurposeVendorToggle
										consented={consented}
										iabState={iabState}
										iabT={iabT}
										isLI={isLI}
										liAllowed={liAllowed}
										noStyle={noStyle}
										vendor={vendor}
									/>
								)}
							</div>
						);
					})}
					{adTechProviders.map((provider) => {
						const providerKey = String(provider.id);
						return (
							<div
								className={cx(noStyle, iabStyles.purposeVendorRow)}
								key={`atp-${providerKey}`}
							>
								<a
									className={cx(noStyle, iabStyles.purposeVendorLink)}
									href={provider.policyUrl}
									rel="noopener noreferrer"
									target="_blank"
								>
									{provider.name}
								</a>
								{row.locked ? null : (
									<Switch.Root
										aria-label={iabT.preferenceCenter.vendorList.consentFor.replace(
											'{name}',
											provider.name
										)}
										checked={adTechProviderConsents[providerKey] ?? false}
										noStyle={noStyle}
										onCheckedChange={(next) =>
											iabState.setAdTechProviderConsent(provider.id, next)
										}
										size="small"
									/>
								)}
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
};

const PurposeRow = ({
	row,
	checked,
	liAllowed,
	liChecked,
	noStyle,
	onToggleConsent,
	onToggleLI,
	onSelectVendor,
	iabState,
	iabT,
}: {
	row: HeadlessIABDisplayRow;
	checked: boolean;
	liAllowed: boolean;
	liChecked: boolean;
	noStyle?: boolean;
	onToggleConsent?: (next: boolean) => void;
	onToggleLI?: (next: boolean) => void;
	onSelectVendor?: (vendorId: HeadlessIABVendorId) => void;
	iabState: IABState;
	iabT: ResolvedIABCopy;
}) => {
	const [open, setOpen] = useState(false);
	const partnerCount = countIABPartners([row]);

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
						{partnerCount > 0 ? (
							<span className={cx(noStyle, iabStyles.rowSub)}>
								{partnerCount}{' '}
								{partnerCount === 1
									? iabT.preferenceCenter.vendorList.partnerSingular
									: iabT.preferenceCenter.vendorList.partnerPlural}
								{liAllowed
									? ` · ${iabT.preferenceCenter.purposeItem.legitimateInterest}`
									: ''}
							</span>
						) : null}
					</span>
				</button>
				<PurposeRowTrailing
					alwaysOnLabel={iabT.common.alwaysOn}
					checked={checked}
					noStyle={noStyle}
					onToggleConsent={onToggleConsent}
					row={row}
				/>
			</div>

			<div
				className={cx(noStyle, iabStyles.details)}
				data-open={open}
				{...inertProps(!open)}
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
						<PurposePartnerList
							iabState={iabState}
							iabT={iabT}
							noStyle={noStyle}
							onSelectVendor={onSelectVendor}
							row={row}
						/>
					</div>
				</div>
			</div>
		</div>
	);
};

const togglePurposeAndVendors = (
	iabState: IABState,
	row: HeadlessIABDisplayRow,
	next: boolean
) => {
	iabState.setPurposeConsent(row.id, next);
	for (const vendor of row.vendors) {
		if (!vendor.usesLegitimateInterest) {
			iabState.setVendorConsent(vendor.id, next);
		}
	}
};

const StackRow = ({
	stack,
	iabState,
	iabT,
	noStyle,
	onSelectVendor,
}: {
	stack: HeadlessIABDisplayStackRow;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	noStyle?: boolean;
	onSelectVendor: (vendorId: HeadlessIABVendorId) => void;
}) => {
	const [open, setOpen] = useState(false);

	const consentPurposes = stack.purposes.filter((p) => p.hasConsentBasis);
	const enabledCount = consentPurposes.filter(
		(p) => iabState.purposeConsents[p.id] ?? false
	).length;
	const allEnabled =
		consentPurposes.length > 0 && enabledCount === consentPurposes.length;
	const partnerCount = countIABPartners(stack.purposes);

	const toggleStack = (next: boolean) => {
		for (const p of consentPurposes) {
			togglePurposeAndVendors(iabState, p, next);
		}
	};

	const hasConsentBasis = consentPurposes.length > 0;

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
							{(
								iabT.preferenceCenter.vendorList.purposeCount ?? '{count}'
							).replace('{count}', String(stack.purposes.length))}{' '}
							· {partnerCount}{' '}
							{partnerCount === 1
								? iabT.preferenceCenter.vendorList.partnerSingular
								: iabT.preferenceCenter.vendorList.partnerPlural}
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
				{...inertProps(!open)}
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
								const liChecked = isLegitimateInterestAllowed(
									iabState,
									'purpose',
									p.id
								);
								return (
									<PurposeRow
										checked={checked}
										iabState={iabState}
										iabT={iabT}
										key={p.testId}
										liAllowed={hasLI}
										liChecked={liChecked}
										noStyle={noStyle}
										onSelectVendor={onSelectVendor}
										onToggleConsent={(next) =>
											togglePurposeAndVendors(iabState, p, next)
										}
										onToggleLI={
											hasLI
												? (next) => iabState.setPurposeObjection(p.id, !next)
												: undefined
										}
										row={p}
									/>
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
	onSelectVendor,
}: {
	row: HeadlessIABDisplayConsentRow;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	noStyle?: boolean;
	onSelectVendor: (vendorId: HeadlessIABVendorId) => void;
}) => {
	if (row.kind === 'stack') {
		return (
			<StackRow
				iabState={iabState}
				iabT={iabT}
				noStyle={noStyle}
				onSelectVendor={onSelectVendor}
				stack={row}
			/>
		);
	}
	if (row.kind === 'special-feature') {
		return (
			<PurposeRow
				checked={iabState.specialFeatureOptIns[row.id] ?? false}
				iabState={iabState}
				iabT={iabT}
				liAllowed={false}
				liChecked={false}
				noStyle={noStyle}
				onSelectVendor={onSelectVendor}
				onToggleConsent={(next) =>
					iabState.setSpecialFeatureOptIn(row.id, next)
				}
				row={row}
			/>
		);
	}
	const hasLI = row.vendors.some((v) => v.usesLegitimateInterest);
	const liChecked = isLegitimateInterestAllowed(iabState, 'purpose', row.id);
	return (
		<PurposeRow
			checked={iabState.purposeConsents[row.id] ?? false}
			iabState={iabState}
			iabT={iabT}
			liAllowed={hasLI}
			liChecked={liChecked}
			noStyle={noStyle}
			onSelectVendor={onSelectVendor}
			onToggleConsent={(next) => togglePurposeAndVendors(iabState, row, next)}
			onToggleLI={
				hasLI
					? (next) => iabState.setPurposeObjection(row.id, !next)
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
	id,
	labelledBy,
	noStyle,
	onSelectVendor,
}: {
	displayModel: HeadlessIABDialogDisplayModel;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	id: string;
	labelledBy: string;
	noStyle?: boolean;
	onSelectVendor: (vendorId: HeadlessIABVendorId) => void;
}) => {
	const [essentialOpen, setEssentialOpen] = useState(false);

	const featuresTitle = iabT.preferenceCenter.features?.title ?? 'Features';
	const featuresText =
		displayModel.featuresStandardText ??
		iabT.preferenceCenter.features?.description;

	return (
		<div
			aria-labelledby={labelledBy}
			className={cx(noStyle, iabStyles.sectionStack)}
			id={id}
			role="tabpanel"
		>
			<div className={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
				{displayModel.consentRows.map((row) => (
					<ConsentRowItem
						iabState={iabState}
						iabT={iabT}
						key={row.testId}
						noStyle={noStyle}
						onSelectVendor={onSelectVendor}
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
							{iabT.preferenceCenter.specialPurposes.title} (
							{displayModel.essentialRows.length}) · {iabT.common.alwaysOn}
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
									iabState={iabState}
									iabT={iabT}
									key={row.testId}
									liAllowed={false}
									liChecked={false}
									noStyle={noStyle}
									onSelectVendor={onSelectVendor}
									row={row}
								/>
							))}
						</div>
					) : null}
				</div>
			) : null}

			{displayModel.featureRows.length > 0 ? (
				<section
					aria-label={featuresTitle}
					className={cx(noStyle, iabStyles.secondarySection)}
					data-testid="iab-consent-dialog-features"
				>
					<div className={cx(noStyle, iabStyles.secondaryTrigger)}>
						<span>
							{featuresTitle} ({displayModel.featureRows.length})
						</span>
					</div>
					<div className={cx(noStyle, iabStyles.secondaryBody)}>
						{featuresText ? (
							<p className={cx(noStyle, iabStyles.featuresCopy)}>
								{featuresText}
							</p>
						) : null}
						{displayModel.featureRows.map((row) => (
							<PurposeRow
								checked={false}
								iabState={iabState}
								iabT={iabT}
								key={row.testId}
								liAllowed={false}
								liChecked={false}
								noStyle={noStyle}
								row={row}
							/>
						))}
					</div>
				</section>
			) : null}

			{(() => {
				const consentStorage = formatIABConsentStorage(
					iabT.preferenceCenter.footer?.consentStorage,
					iabState.consentMaxDays
				);
				return consentStorage ? (
					<p className={cx(noStyle, iabStyles.consentNotice)}>
						{consentStorage}
					</p>
				) : null;
			})()}
		</div>
	);
};

// oxlint-disable-next-line complexity -- Full TCF 2.4 vendor disclosure list.
const VendorItemRow = ({
	vendor,
	gvl,
	featuresStandardText,
	iabState,
	iabT,
	noStyle,
	purposeNames,
	defaultOpen = false,
}: {
	vendor: HeadlessIABProcessedVendor;
	gvl: GlobalVendorList | null;
	featuresStandardText: string | undefined;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	noStyle?: boolean;
	purposeNames: Record<number, string>;
	defaultOpen?: boolean;
}) => {
	const [open, setOpen] = useState(defaultOpen);
	const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
	if (defaultOpen !== prevDefaultOpen) {
		setPrevDefaultOpen(defaultOpen);
		if (defaultOpen) {
			setOpen(true);
		}
	}

	const key = String(vendor.id);
	const consented = iabState.vendorConsents[key] ?? false;
	const hasConsent = vendor.purposes.length > 0;
	const hasLI = vendor.legIntPurposes.length > 0;
	const liAllowed = isLegitimateInterestAllowed(iabState, 'vendor', vendor.id);

	const maxAge = formatVendorMaxAge(
		vendor.cookieMaxAgeSeconds,
		vendor.cookieRefresh,
		iabT.preferenceCenter.vendorList
	);
	const standardRetentionDays = vendor.dataRetention?.stdRetention;

	const specialPurposes = useMemo(() => {
		if (!gvl) {
			return [];
		}
		return vendor.specialPurposes
			.map((id) => gvl.specialPurposes?.[id])
			.filter((sp): sp is NonNullable<typeof sp> => Boolean(sp));
	}, [gvl, vendor.specialPurposes]);

	const specialFeatures = useMemo(() => {
		if (!gvl) {
			return [];
		}
		return vendor.specialFeatures
			.map((id) => gvl.specialFeatures?.[id])
			.filter((sf): sf is NonNullable<typeof sf> => Boolean(sf));
	}, [gvl, vendor.specialFeatures]);

	const features = useMemo(() => {
		if (!gvl) {
			return [];
		}
		return (vendor.features ?? [])
			.map((id) => gvl.features?.[id])
			.filter((f): f is NonNullable<typeof f> => Boolean(f));
	}, [gvl, vendor.features]);

	const dataDeclaration = vendor.dataDeclaration ?? [];
	const hasLinks = Boolean(
		vendor.policyUrl ||
		vendor.legitimateInterestUrl ||
		vendor.deviceStorageDisclosureUrl
	);
	const hasPills = Boolean(
		vendor.usesCookies ||
		vendor.usesNonCookieAccess ||
		maxAge ||
		standardRetentionDays
	);

	return (
		<div
			className={cx(noStyle, iabStyles.row)}
			data-testid={`iab-vendor-${vendor.id}`}
			id={`vendor-${key}`}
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
							{vendor.isCustom ? (
								<span className={cx(noStyle, iabStyles.customBadge)}>
									{iabT.common.customPartner}
								</span>
							) : null}
						</span>
						<span className={cx(noStyle, iabStyles.rowSub)}>
							{formatVendorSubtitle(
								vendor.purposes.length,
								vendor.legIntPurposes.length,
								iabT.preferenceCenter.vendorList
							)}
						</span>
					</span>
				</button>
				{hasConsent ? (
					<Switch.Root
						aria-label={iabT.preferenceCenter.vendorList.consentFor.replace(
							'{name}',
							vendor.name
						)}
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
				{...inertProps(!open)}
			>
				<div className={cx(noStyle, iabStyles.detailsInner)}>
					<div className={cx(noStyle, iabStyles.detailsBody)}>
						{hasPills ? (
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
									<span className={cx(noStyle, iabStyles.pill)}>{maxAge}</span>
								) : null}
								{standardRetentionDays ? (
									<span className={cx(noStyle, iabStyles.pill)}>
										{iabT.preferenceCenter.vendorList.retention.replace(
											'{days}',
											String(standardRetentionDays)
										)}
									</span>
								) : null}
							</div>
						) : null}

						{hasLinks ? (
							<div className={cx(noStyle, iabStyles.vendorLinks)}>
								<VendorExternalLink
									href={vendor.policyUrl}
									label={iabT.preferenceCenter.vendorList.privacyPolicy}
									noStyle={noStyle}
								/>
								<VendorExternalLink
									href={vendor.legitimateInterestUrl}
									label={iabT.preferenceCenter.purposeItem.legitimateInterest}
									noStyle={noStyle}
								/>
								<VendorExternalLink
									href={vendor.deviceStorageDisclosureUrl}
									label={iabT.preferenceCenter.vendorList.storageDisclosure}
									noStyle={noStyle}
								/>
							</div>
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
									{iabT.preferenceCenter.vendorList.purposes} (
									{vendor.purposes.length})
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{vendor.purposes.map((pid) => {
										const retentionDays =
											vendor.dataRetention?.purposes?.[pid] ??
											standardRetentionDays;
										return (
											<li key={pid}>
												{purposeNames[pid] ??
													iabT.preferenceCenter.vendorList.purposeFallback.replace(
														'{id}',
														String(pid)
													)}
												{formatRetained(iabT, retentionDays)}
											</li>
										);
									})}
								</ul>
							</div>
						) : null}

						{vendor.legIntPurposes.length > 0 ? (
							<div>
								<p className={cx(noStyle, iabStyles.sectionLabel)}>
									{iabT.preferenceCenter.vendorList.legitimateInterest} (
									{vendor.legIntPurposes.length})
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{vendor.legIntPurposes.map((pid) => {
										const retentionDays =
											vendor.dataRetention?.purposes?.[pid] ??
											standardRetentionDays;
										return (
											<li key={pid}>
												{purposeNames[pid] ??
													iabT.preferenceCenter.vendorList.purposeFallback.replace(
														'{id}',
														String(pid)
													)}
												{formatRetained(iabT, retentionDays)}
											</li>
										);
									})}
								</ul>
							</div>
						) : null}

						{dataDeclaration.length > 0 ? (
							<div>
								<p className={cx(noStyle, iabStyles.sectionLabel)}>
									{iabT.preferenceCenter.vendorList.dataCategories} (
									{dataDeclaration.length})
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{dataDeclaration.map((catId) => {
										const category = gvl?.dataCategories?.[catId];
										return (
											<li
												key={catId}
												title={category?.description}
											>
												{category?.name ??
													iabT.preferenceCenter.vendorList.dataCategoryFallback.replace(
														'{id}',
														String(catId)
													)}
											</li>
										);
									})}
								</ul>
							</div>
						) : null}

						{specialPurposes.length > 0 ? (
							<div>
								<p className={cx(noStyle, iabStyles.sectionLabel)}>
									{iabT.preferenceCenter.vendorList.specialPurposes} (
									{specialPurposes.length})
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{specialPurposes.map((sp) => {
										const retentionDays =
											vendor.dataRetention?.specialPurposes?.[sp.id] ??
											standardRetentionDays;
										return (
											<li key={sp.id}>
												{sp.name}
												{formatRetained(iabT, retentionDays)}
											</li>
										);
									})}
								</ul>
								{iabT.preferenceCenter.vendorList.requiredNotice ? (
									<p className={cx(noStyle, iabStyles.detailsCopy)}>
										{iabT.preferenceCenter.vendorList.requiredNotice}
									</p>
								) : null}
							</div>
						) : null}

						{specialFeatures.length > 0 ? (
							<div>
								<p className={cx(noStyle, iabStyles.sectionLabel)}>
									{iabT.preferenceCenter.vendorList.specialFeatures} (
									{specialFeatures.length})
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{specialFeatures.map((sf) => (
										<li key={sf.id}>{sf.name}</li>
									))}
								</ul>
							</div>
						) : null}

						{features.length > 0 ? (
							<div>
								<p className={cx(noStyle, iabStyles.sectionLabel)}>
									{iabT.preferenceCenter.vendorList.features} ({features.length}
									)
								</p>
								<ul className={cx(noStyle, iabStyles.purposeSubList)}>
									{features.map((feature) => (
										<li key={feature.id}>
											{feature.name}
											{feature.description ? (
												<span className={cx(noStyle, iabStyles.featureDesc)}>
													{' '}
													{feature.description}
												</span>
											) : null}
										</li>
									))}
								</ul>
								<p
									className={cx(noStyle, iabStyles.detailsCopy)}
									data-testid={`vendor-${key}-features-standard-text`}
								>
									{featuresStandardText}
								</p>
							</div>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
};

const AdTechProviderRow = ({
	provider,
	consented,
	iabT,
	noStyle,
	onToggle,
}: {
	provider: AdTechProvider;
	consented: boolean;
	iabT: ResolvedIABCopy;
	noStyle?: boolean;
	onToggle: (next: boolean) => void;
}) => (
	<div
		className={cx(noStyle, iabStyles.row)}
		data-testid={`iab-ad-tech-provider-${provider.id}`}
		id={`ad-tech-provider-${provider.id}`}
	>
		<div className={cx(noStyle, iabStyles.rowMain)}>
			<div className={cx(noStyle, iabStyles.rowMeta)}>
				<span className={cx(noStyle, iabStyles.rowTitle)}>{provider.name}</span>
				<VendorExternalLink
					href={provider.policyUrl}
					label={iabT.preferenceCenter.vendorList.privacyPolicy}
					noStyle={noStyle}
				/>
			</div>
			<Switch.Root
				aria-label={iabT.preferenceCenter.vendorList.consentFor.replace(
					'{name}',
					provider.name
				)}
				checked={consented}
				noStyle={noStyle}
				onCheckedChange={onToggle}
				size="small"
			/>
		</div>
	</div>
);

const VendorsTabPanel = ({
	vendors,
	adTechProviders,
	gvl,
	featuresStandardText,
	iabState,
	iabT,
	id,
	labelledBy,
	noStyle,
	purposeNames,
	selectedVendorId,
	onClearSelectedVendor,
}: {
	vendors: readonly HeadlessIABProcessedVendor[];
	adTechProviders: readonly AdTechProvider[];
	gvl: GlobalVendorList | null;
	featuresStandardText: string | undefined;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	id: string;
	labelledBy: string;
	noStyle?: boolean;
	purposeNames: Record<number, string>;
	selectedVendorId: HeadlessIABVendorId | null;
	onClearSelectedVendor: () => void;
}) => {
	const [query, setQuery] = useState('');

	const filteredVendors = useMemo(() => {
		if (selectedVendorId !== null) {
			return vendors.filter((v) => String(v.id) === String(selectedVendorId));
		}
		const q = query.trim().toLowerCase();
		if (!q) {
			return vendors;
		}
		return vendors.filter((v) => v.name.toLowerCase().includes(q));
	}, [query, selectedVendorId, vendors]);

	const filteredAdTechProviders = useMemo(() => {
		if (selectedVendorId !== null) {
			return EMPTY_AD_TECH_PROVIDERS;
		}
		const q = query.trim().toLowerCase();
		if (!q) {
			return adTechProviders;
		}
		return adTechProviders.filter((p) => p.name.toLowerCase().includes(q));
	}, [adTechProviders, query, selectedVendorId]);

	const filteredIABVendors = useMemo(
		() => filteredVendors.filter((v) => !v.isCustom),
		[filteredVendors]
	);
	const filteredCustomVendors = useMemo(
		() => filteredVendors.filter((v) => v.isCustom),
		[filteredVendors]
	);

	const totalCount = vendors.length + adTechProviders.length;
	const filteredCount = filteredVendors.length + filteredAdTechProviders.length;
	const adTechProviderConsents =
		iabState.adTechProviderConsents ?? EMPTY_CONSENTS;

	return (
		<div
			aria-labelledby={labelledBy}
			id={id}
			role="tabpanel"
		>
			{selectedVendorId === null ? (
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
						{filteredCount}/{totalCount}
					</span>
				</div>
			) : (
				<div className={cx(noStyle, iabStyles.selectedBanner)}>
					<span>{iabT.common.showingSelectedVendor}</span>
					<button
						className={cx(noStyle, iabStyles.selectedBannerClear)}
						onClick={onClearSelectedVendor}
						type="button"
					>
						{iabT.common.clearSelection}
					</button>
				</div>
			)}

			{filteredCount === 0 ? (
				<div className={cx(noStyle, expandStyles.group, iabStyles.groupReset)}>
					<p className={cx(noStyle, iabStyles.emptyState)}>
						{iabT.preferenceCenter.vendorList.noVendorsFound.replace(
							'{searchTerm}',
							query
						)}
					</p>
				</div>
			) : (
				<>
					{filteredIABVendors.length > 0 ? (
						<div>
							<p className={cx(noStyle, iabStyles.sectionHeading)}>
								{iabT.preferenceCenter.vendorList.iabVendorsHeading} (
								{filteredIABVendors.length})
							</p>
							{iabT.preferenceCenter.vendorList.iabVendorsNotice ? (
								<p className={cx(noStyle, iabStyles.legalNote)}>
									{iabT.preferenceCenter.vendorList.iabVendorsNotice}
								</p>
							) : null}
							<div
								className={cx(
									noStyle,
									expandStyles.group,
									iabStyles.groupReset
								)}
							>
								{filteredIABVendors.map((vendor) => (
									<VendorItemRow
										defaultOpen={
											selectedVendorId !== null &&
											String(vendor.id) === String(selectedVendorId)
										}
										featuresStandardText={featuresStandardText}
										gvl={gvl}
										iabState={iabState}
										iabT={iabT}
										key={vendor.id}
										noStyle={noStyle}
										purposeNames={purposeNames}
										vendor={vendor}
									/>
								))}
							</div>
						</div>
					) : null}

					{filteredCustomVendors.length > 0 ? (
						<div>
							<p className={cx(noStyle, iabStyles.sectionHeading)}>
								{iabT.preferenceCenter.vendorList.customVendorsHeading} (
								{filteredCustomVendors.length})
							</p>
							{iabT.preferenceCenter.vendorList.customVendorsNotice ? (
								<p className={cx(noStyle, iabStyles.legalNote)}>
									{iabT.preferenceCenter.vendorList.customVendorsNotice}
								</p>
							) : null}
							<div
								className={cx(
									noStyle,
									expandStyles.group,
									iabStyles.groupReset
								)}
							>
								{filteredCustomVendors.map((vendor) => (
									<VendorItemRow
										defaultOpen={
											selectedVendorId !== null &&
											String(vendor.id) === String(selectedVendorId)
										}
										featuresStandardText={featuresStandardText}
										gvl={gvl}
										iabState={iabState}
										iabT={iabT}
										key={vendor.id}
										noStyle={noStyle}
										purposeNames={purposeNames}
										vendor={vendor}
									/>
								))}
							</div>
						</div>
					) : null}

					{filteredAdTechProviders.length > 0 ? (
						<div>
							<p className={cx(noStyle, iabStyles.sectionHeading)}>
								{iabT.preferenceCenter.vendorList.adTechProvidersHeading} (
								{filteredAdTechProviders.length})
							</p>
							{iabT.preferenceCenter.vendorList.adTechProvidersNotice ? (
								<p className={cx(noStyle, iabStyles.legalNote)}>
									{iabT.preferenceCenter.vendorList.adTechProvidersNotice}
								</p>
							) : null}
							<div
								className={cx(
									noStyle,
									expandStyles.group,
									iabStyles.groupReset
								)}
							>
								{filteredAdTechProviders.map((provider) => (
									<AdTechProviderRow
										consented={
											adTechProviderConsents[String(provider.id)] ?? false
										}
										iabT={iabT}
										key={provider.id}
										noStyle={noStyle}
										onToggle={(next) =>
											iabState.setAdTechProviderConsent(provider.id, next)
										}
										provider={provider}
									/>
								))}
							</div>
						</div>
					) : null}
				</>
			)}
		</div>
	);
};

export interface IABFoldingTabsBodyProps {
	activeTab: HeadlessIABPreferenceTab;
	gutterClassName?: string;
	iabState: IABState;
	iabT: ResolvedIABCopy;
	language?: string;
	noStyle?: boolean;
	onReady?: () => void;
	onSelectTab: (tab: HeadlessIABPreferenceTab) => void;
	scrollRef: RefObject<HTMLDivElement | null>;
}

export const IABFoldingTabsBody = ({
	activeTab,
	gutterClassName,
	iabState,
	iabT,
	language,
	noStyle,
	onReady,
	onSelectTab,
	scrollRef,
}: IABFoldingTabsBodyProps) => {
	const sheetsReady = useSurfaceSheetsReady(IAB_FOLDING_SHEETS, noStyle);
	const [selectedVendorId, setSelectedVendorId] =
		useState<HeadlessIABVendorId | null>(null);
	const [prevActiveTab, setPrevActiveTab] = useState(activeTab);
	if (activeTab !== prevActiveTab) {
		setPrevActiveTab(activeTab);
		if (activeTab === 'purposes' && selectedVendorId !== null) {
			setSelectedVendorId(null);
		}
	}

	useBrowserLayoutEffect(() => {
		if (sheetsReady) {
			onReady?.();
		}
	}, [onReady, sheetsReady]);

	const displayModel = useMemo(
		() => resolveIABDialogDisplayModel({ ...iabState, language }),
		[iabState, language]
	);
	const restrictedGvl = useMemo(
		() =>
			iabState.gvl
				? applyPublisherRestrictionsToGVL(
						iabState.gvl,
						iabState.publisherRestrictions
					)
				: null,
		[iabState.gvl, iabState.publisherRestrictions]
	);
	const vendors = useMemo(
		() => buildProcessedVendors(iabState, language),
		[iabState, language]
	);
	const purposeNames = useMemo(
		() => buildPurposeNames(iabState.gvl?.purposes),
		[iabState.gvl?.purposes]
	);

	const adTechProviders = iabState.adTechProviders ?? EMPTY_AD_TECH_PROVIDERS;
	const totalVendorCount = vendors.length + adTechProviders.length;
	const isLoading = iabState.isLoadingGVL || !iabState.gvl;
	const featuresStandardText =
		displayModel.featuresStandardText ??
		iabT.preferenceCenter.features?.description;

	const handleSelectVendor = useCallback(
		(vendorId: HeadlessIABVendorId) => {
			setSelectedVendorId(vendorId);
			onSelectTab('vendors');
		},
		[onSelectTab]
	);

	const handleClearSelectedVendor = useCallback(() => {
		setSelectedVendorId(null);
	}, []);

	const handleSelectTab = useCallback(
		(tab: HeadlessIABPreferenceTab) => {
			setSelectedVendorId(null);
			onSelectTab(tab);
		},
		[onSelectTab]
	);

	const idPrefix = useId().replace(/:/gu, '');
	const purposesTabId = `inth-iab-${idPrefix}-tab-purposes`;
	const vendorsTabId = `inth-iab-${idPrefix}-tab-vendors`;
	const purposesPanelId = `inth-iab-${idPrefix}-panel-purposes`;
	const vendorsPanelId = `inth-iab-${idPrefix}-panel-vendors`;
	const purposesTabRef = useRef<HTMLButtonElement>(null);
	const vendorsTabRef = useRef<HTMLButtonElement>(null);

	const handleTabKeyDown = useCallback(
		(
			event: ReactKeyboardEvent<HTMLButtonElement>,
			currentTab: HeadlessIABPreferenceTab
		) => {
			const nextTab = getRovingTabKeyResult({
				currentValue: currentTab,
				dir: resolveTabDirection(event.currentTarget),
				key: event.key,
				triggerValues: ['purposes', 'vendors'] as const,
			});
			if (!nextTab) {
				return;
			}
			event.preventDefault();
			handleSelectTab(nextTab);
			if (nextTab === 'purposes') {
				purposesTabRef.current?.focus();
			} else {
				vendorsTabRef.current?.focus();
			}
		},
		[handleSelectTab]
	);

	let tabBody = (
		<VendorsTabPanel
			adTechProviders={adTechProviders}
			featuresStandardText={featuresStandardText}
			gvl={restrictedGvl}
			iabState={iabState}
			iabT={iabT}
			id={vendorsPanelId}
			labelledBy={vendorsTabId}
			noStyle={noStyle}
			onClearSelectedVendor={handleClearSelectedVendor}
			purposeNames={purposeNames}
			selectedVendorId={selectedVendorId}
			vendors={vendors}
		/>
	);
	if (isLoading) {
		tabBody = (
			<div
				aria-labelledby={
					activeTab === 'purposes' ? purposesTabId : vendorsTabId
				}
				id={activeTab === 'purposes' ? purposesPanelId : vendorsPanelId}
				role="tabpanel"
			>
				<output className={cx(noStyle, iabStyles.loadingState)}>
					<span>{iabT.common.loading}</span>
				</output>
			</div>
		);
	} else if (activeTab === 'purposes') {
		tabBody = (
			<PurposesTabPanel
				displayModel={displayModel}
				iabState={iabState}
				iabT={iabT}
				id={purposesPanelId}
				labelledBy={purposesTabId}
				noStyle={noStyle}
				onSelectVendor={handleSelectVendor}
			/>
		);
	}

	return (
		<>
			<SurfaceStyles
				noStyle={noStyle}
				sheets={IAB_FOLDING_SHEETS}
			/>
			{sheetsReady ? (
				<>
					<div className={cx(noStyle, gutterClassName, iabStyles.tabBarWrap)}>
						<div
							aria-label={iabT.preferenceCenter.title}
							className={cx(noStyle, iabStyles.tabBar)}
							role="tablist"
						>
							<button
								aria-controls={purposesPanelId}
								aria-selected={activeTab === 'purposes'}
								className={cx(noStyle, iabStyles.tab)}
								data-state={activeTab === 'purposes' ? 'active' : 'inactive'}
								data-testid="iab-folding-tab-purposes"
								id={purposesTabId}
								onClick={() => handleSelectTab('purposes')}
								onKeyDown={(event) => handleTabKeyDown(event, 'purposes')}
								ref={purposesTabRef}
								role="tab"
								tabIndex={activeTab === 'purposes' ? 0 : -1}
								type="button"
							>
								<span>{iabT.preferenceCenter.tabs.purposes}</span>
								{isLoading ? null : (
									<span className={cx(noStyle, iabStyles.tabCount)}>
										({displayModel.purposeTabCount})
									</span>
								)}
							</button>
							<button
								aria-controls={vendorsPanelId}
								aria-selected={activeTab === 'vendors'}
								className={cx(noStyle, iabStyles.tab)}
								data-state={activeTab === 'vendors' ? 'active' : 'inactive'}
								data-testid="iab-folding-tab-vendors"
								id={vendorsTabId}
								onClick={() => handleSelectTab('vendors')}
								onKeyDown={(event) => handleTabKeyDown(event, 'vendors')}
								ref={vendorsTabRef}
								role="tab"
								tabIndex={activeTab === 'vendors' ? 0 : -1}
								type="button"
							>
								<span>{iabT.preferenceCenter.tabs.vendors}</span>
								{isLoading ? null : (
									<span className={cx(noStyle, iabStyles.tabCount)}>
										({totalVendorCount})
									</span>
								)}
							</button>
						</div>
					</div>

					<div
						className={cx(noStyle, expandStyles.scroll)}
						ref={scrollRef}
						tabIndex={-1}
					>
						{tabBody}
					</div>
				</>
			) : null}
		</>
	);
};
