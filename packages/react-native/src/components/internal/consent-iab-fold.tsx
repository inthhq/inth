/**
 * The IAB TCF banner: one surface that folds open, as the web's
 * `IABConsentBanner` does since it absorbed `IABConsentDialog` (web #267).
 *
 * Folded, it is the first layer: what the partners do, how many there are,
 * Customize, then Reject All and Accept All at equal weight. Customize, or
 * the partner count, unfolds the preference centre in the same card: the
 * purposes and the partner list, Google's Additional Consent providers among
 * them, with Save. The provider list is in the partner tab, so a subject can
 * read and switch it before any save, which Additional Consent v2 asks of a
 * certified CMP.
 *
 * It reads the vendor list and the native core's disclosure off the snapshot
 * (`buildIabDisclosure`) and stages through `useIAB()`, so a save commits the
 * same draft a headless screen would.
 */

import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import { useSaveConsents } from '../../hooks/use-consent-actions';
import { useConsentSelector } from '../../hooks/use-consent-selector';
import { useIAB, useIABSnapshot } from '../../hooks/use-iab';
import type { IABDraftHandle } from '../../hooks/use-iab';
import type {
	ConsentSnapshot,
	NativeAdTechProvider,
	NativeIABDisclosure,
} from '../../protocol';
import type {
	ConsentIabDisplayModel,
	ConsentIabProcessedVendor,
	ConsentIabTab,
} from '../iab-display.model';
import { buildIabDisclosure } from './build-iab-display.model';
import { CONSENT_BUTTON_ROW_ITEM, ConsentButton } from './consent-button';
import { ConsentCloseButton } from './consent-close-button';
import { ConsentIabFeatureSection } from './consent-iab-feature-section';
import { ConsentIabLockedSection } from './consent-iab-locked-section';
import { ConsentIabPurposeRow } from './consent-iab-purpose-row';
import { ConsentIabStackRow } from './consent-iab-stack-row';
import { ConsentIabVendorRow } from './consent-iab-vendor-row';
import {
	ConsentSurfaceBody,
	ConsentSurfaceFooter,
	ConsentSurfaceHeader,
	ConsentSurfaceTitle,
	useConsentSurfaceFrame,
} from './consent-surface';
import { ConsentSwitch } from './consent-switch';
import { iabCopyFromBundle, withCount, withTotal } from './iab-copy.model';
import type { ConsentIabCopy } from './iab-copy.model';
import { useAnnounceOnOpen } from './use-announce-on-open';

/** The heading's copy and the × beside it. */
const HEADER_ROW: ViewStyle = {
	alignItems: 'flex-start',
	flexDirection: 'row',
	gap: 12,
};

const HEADER_COPY: ViewStyle = { flex: 1, minWidth: 0 };

/** One provider: its name and policy link, then its switch. */
const PROVIDER_ROW: ViewStyle = {
	alignItems: 'center',
	flexDirection: 'row',
	gap: 12,
	paddingVertical: 6,
};

const PROVIDER_COPY: ViewStyle = { flex: 1, gap: 2, minWidth: 0 };

const LIST_GAP: ViewStyle = { gap: 6 };

/** A link at the start of its line, under the provider's name. */
const LINK_START: ViewStyle = { alignSelf: 'flex-start' };

/** The words, from the snapshot's translations bundle. */
const selectIabCopy = (snapshot: ConsentSnapshot): ConsentIabCopy =>
	iabCopyFromBundle(snapshot.translations?.translations);

const isCopyEqual = (left: ConsentIabCopy, right: ConsentIabCopy): boolean =>
	(Object.keys(left) as (keyof ConsentIabCopy)[]).every(
		(key) => left[key] === right[key]
	);

/** Whether this snapshot is an IAB TCF policy with a vendor list to disclose. */
export const selectIabBanner = (snapshot: ConsentSnapshot): boolean =>
	snapshot.model === 'iab' && Boolean(snapshot.iab?.gvl);

/** The draft's lists as the row components read them. */
const selectionOf = function selectionOf(
	iab: IABDraftHandle | null,
	model: ConsentIabDisplayModel
) {
	const choices = iab?.choices;
	const has = (
		list: readonly (number | string)[] | undefined,
		id: number | string
	) => list?.some((entry) => String(entry) === String(id)) ?? false;
	const purposeConsents: Record<number, boolean> = {};
	for (const purpose of model.data.purposes) {
		purposeConsents[purpose.id] = has(choices?.purposeConsents, purpose.id);
	}
	return {
		adTechProvider: (id: number) =>
			has(choices?.adTechProviderConsents ?? [], id),
		purposeConsents,
		specialFeature: (id: number) => has(choices?.specialFeatureOptIns, id),
		vendorConsented: (vendor: ConsentIabProcessedVendor) =>
			vendor.isCustom === true
				? has(choices?.customVendorConsents, vendor.id)
				: has(choices?.vendorConsents, vendor.id),
		// Legitimate interest is on until the subject objects to it.
		vendorLegitimateInterest: (vendor: ConsentIabProcessedVendor) => {
			if (choices === undefined) {
				return true;
			}
			return vendor.isCustom === true
				? has(choices.customVendorLegitimateInterests, vendor.id)
				: has(choices.vendorLegitimateInterests, vendor.id);
		},
	};
};

/**
 * Opens a provider's privacy policy. `openURL` rejects when nothing on the
 * device claims the link, and the switch beside it still works then.
 */
const openPolicy = async (url: string): Promise<void> => {
	try {
		await Linking.openURL(url);
	} catch {
		// Nothing to open it with: leave the banner as it is.
	}
};

/** Props for {@link AdTechProviders}. */
interface AdTechProvidersProps {
	readonly copy: ConsentIabCopy;
	readonly editable: boolean;
	readonly isOn: (id: number) => boolean;
	readonly onToggle: (id: number, value: boolean) => void;
	readonly parts: ReturnType<typeof useConsentSurfaceFrame>['parts'];
	readonly providers: readonly NativeAdTechProvider[];
	readonly theme: ReturnType<typeof useConsentSurfaceFrame>['theme'];
}

/**
 * Google's Additional Consent providers, apart from the IAB vendors: each
 * with its privacy policy and a switch, and the note that a provider's
 * consent counts only with device storage and personalised advertising.
 */
const AdTechProviders = ({
	copy,
	editable,
	isOn,
	onToggle,
	parts,
	providers,
	theme,
}: AdTechProvidersProps): ReactNode =>
	providers.length === 0 ? null : (
		<View testID="consent-iab-group-google-atp">
			<Text
				accessibilityRole="header"
				style={parts.sectionHeading}
			>
				{withTotal(copy.adTechProvidersHeading, providers.length)}
			</Text>
			<Text style={parts.description}>{copy.adTechProvidersNotice}</Text>
			{providers.map((provider) => (
				<View
					key={provider.id}
					style={PROVIDER_ROW}
					testID={`consent-iab-atp-${String(provider.id)}`}
				>
					<View style={PROVIDER_COPY}>
						<Text style={parts.rowTitle}>{provider.name}</Text>
						{provider.policyUrl === '' ? null : (
							<ConsentButton
								accessibilityLabel={`${provider.name}: ${copy.privacyPolicy}`}
								kind="link"
								label={copy.privacyPolicy}
								onPress={() => {
									void openPolicy(provider.policyUrl);
								}}
								parts={parts}
								style={LINK_START}
							/>
						)}
					</View>
					<ConsentSwitch
						disabled={!editable}
						label={provider.name}
						onValueChange={(value) => {
							onToggle(provider.id, value);
						}}
						parts={parts}
						testID={`consent-iab-atp-switch-${String(provider.id)}`}
						theme={theme}
						value={isOn(provider.id)}
					/>
				</View>
			))}
		</View>
	);

/** Props for {@link FoldedIabLayer}. */
interface FoldedIabLayerProps {
	readonly busy: boolean;
	readonly copy: ConsentIabCopy;
	/** Reject All and Accept All. */
	readonly decisions: ReactNode;
	/** The refused save's message, or nothing. */
	readonly failure: ReactNode;
	readonly model: ConsentIabDisplayModel;
	readonly summary: NativeIABDisclosure['bannerSummary'] | undefined;
	readonly unfold: (tab: ConsentIabTab) => void;
}

/**
 * The folded first layer: what the partners do, how many there are, and
 * the equal-weight decisions with Customize below them.
 */
const FoldedIabLayer = ({
	busy,
	copy,
	decisions,
	failure,
	model,
	summary,
	unfold,
}: FoldedIabLayerProps): ReactNode => {
	const { parts } = useConsentSurfaceFrame();
	const partnerCount = summary?.vendorCount ?? model.vendorTabCount;
	const items =
		summary?.displayItems ?? model.data.purposes.map((purpose) => purpose.name);
	const claimsInterest = model.vendors.some(
		(vendor) => vendor.legIntPurposes.length > 0
	);
	return (
		<>
			<ConsentSurfaceHeader>
				<ConsentSurfaceTitle>{copy.title}</ConsentSurfaceTitle>
			</ConsentSurfaceHeader>
			<ConsentSurfaceBody testID="inth.first-layer.body">
				<Text style={parts.description}>
					{copy.bannerDescription.replace(
						'{partnerCount}',
						String(partnerCount)
					)}
				</Text>
				{items.map((item) => (
					<Text
						key={item}
						style={parts.description}
					>
						{`• ${item}`}
					</Text>
				))}
				{(summary?.remainingCount ?? 0) > 0 ? (
					<Text style={parts.description}>
						{withCount(copy.andMore, summary?.remainingCount ?? 0)}
					</Text>
				) : null}
				{claimsInterest ? (
					<Text style={parts.description}>{copy.legitimateInterestNotice}</Text>
				) : null}
				<Text style={parts.description}>{copy.scope}</Text>
				<ConsentButton
					kind="link"
					label={withCount(copy.partnersLink, partnerCount)}
					onPress={() => {
						unfold('vendors');
					}}
					parts={parts}
					testID="inth.iab.partners"
				/>
			</ConsentSurfaceBody>
			<ConsentSurfaceFooter>
				{failure}
				{decisions}
				<ConsentButton
					disabled={busy}
					label={copy.customize}
					onPress={() => {
						unfold('purposes');
					}}
					parts={parts}
					testID="inth.first-layer.customize"
				/>
			</ConsentSurfaceFooter>
		</>
	);
};

/** Props for {@link ConsentIabFold}. */
export interface ConsentIabFoldProps {
	/** Whether the preference centre is unfolded. */
	readonly unfolded: boolean;
	/** Unfold onto a tab. */
	readonly unfold: (tab: ConsentIabTab) => void;
	/** Fold back to the first layer. */
	readonly fold: () => void;
	/** The tab showing while unfolded. */
	readonly tab: ConsentIabTab;
	/** Shown when a save is refused. */
	readonly saveError: string;
}

/**
 * The IAB banner's content, folded or unfolded.
 *
 * @param props - Fold state.
 * @returns The header, body and footer slots.
 */
export const ConsentIabFold = ({
	fold,
	saveError,
	tab,
	unfold,
	unfolded,
}: ConsentIabFoldProps): ReactNode => {
	const snapshot = useIABSnapshot();
	const disclosure = useMemo(() => buildIabDisclosure(snapshot), [snapshot]);
	const copy = useConsentSelector(selectIabCopy, isCopyEqual);
	const iab = useIAB();
	const saveConsents = useSaveConsents();
	const { parts, theme } = useConsentSurfaceFrame();
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const pending = useRef(false);
	useAnnounceOnOpen(failed, saveError);

	if (disclosure === null) {
		return null;
	}
	const { adTechProviders, model } = disclosure;
	const summary = snapshot?.disclosure?.bannerSummary;
	const selection = selectionOf(iab, model);

	const write = async (act: () => Promise<{ ok: boolean }>): Promise<void> => {
		if (pending.current) {
			return;
		}
		pending.current = true;
		setBusy(true);
		setFailed(false);
		let saved = false;
		try {
			saved = (await act()).ok;
		} catch {
			saved = false;
		}
		pending.current = false;
		setBusy(false);
		setFailed(!saved);
		// A recorded decision closes the preference centre; a refused one keeps
		// the person's choices on screen beside the error.
		if (saved) {
			fold();
		}
	};

	const decisions = (
		<View style={parts.row}>
			<ConsentButton
				disabled={busy}
				kind="secondary"
				label={copy.rejectAll}
				onPress={() => {
					void write(() => saveConsents('none'));
				}}
				parts={parts}
				style={CONSENT_BUTTON_ROW_ITEM}
				testID={unfolded ? 'consent-iab-reject' : 'inth.first-layer.reject-all'}
			/>
			<ConsentButton
				disabled={busy}
				kind="secondary"
				label={copy.acceptAll}
				onPress={() => {
					void write(() => saveConsents('all'));
				}}
				parts={parts}
				style={CONSENT_BUTTON_ROW_ITEM}
				testID={unfolded ? 'consent-iab-accept' : 'inth.first-layer.accept-all'}
			/>
		</View>
	);
	const failure = failed ? (
		<Text
			accessibilityRole="alert"
			style={parts.description}
		>
			{saveError}
		</Text>
	) : null;

	if (!unfolded) {
		return (
			<FoldedIabLayer
				busy={busy}
				copy={copy}
				decisions={decisions}
				failure={failure}
				model={model}
				summary={summary}
				unfold={unfold}
			/>
		);
	}

	const editable = iab !== null;
	const tabs: { label: string; value: ConsentIabTab }[] = [
		{
			label: withTotal(copy.purposes, model.purposeTabCount),
			value: 'purposes',
		},
		{ label: withTotal(copy.vendors, model.vendorTabCount), value: 'vendors' },
	];
	const registered = model.vendors.filter((vendor) => vendor.isCustom !== true);
	const custom = model.vendors.filter((vendor) => vendor.isCustom === true);
	const storageDays = snapshot?.disclosure?.consentStorageMaxDays ?? null;

	const vendorList = (
		heading: string,
		vendors: readonly ConsentIabProcessedVendor[],
		group: 'iab' | 'custom'
	): ReactNode =>
		vendors.length === 0 ? null : (
			<View testID={`consent-iab-group-${group}`}>
				<Text style={parts.sectionHeading}>{heading}</Text>
				<View style={LIST_GAP}>
					{vendors.map((vendor) => (
						<ConsentIabVendorRow
							copy={copy}
							key={String(vendor.id)}
							model={model}
							onToggleConsent={(value) => {
								iab?.setVendorConsent(vendor.id, value);
							}}
							onToggleObjection={(value) => {
								iab?.setVendorLegitimateInterest(vendor.id, value);
							}}
							parts={parts}
							theme={theme}
							vendor={vendor}
							vendorConsented={selection.vendorConsented(vendor)}
							vendorLegitimateInterest={selection.vendorLegitimateInterest(
								vendor
							)}
						/>
					))}
				</View>
			</View>
		);

	return (
		<>
			<ConsentSurfaceHeader>
				<View style={HEADER_ROW}>
					<View style={HEADER_COPY}>
						<ConsentSurfaceTitle>{copy.title}</ConsentSurfaceTitle>
						<Text style={parts.description}>{copy.description}</Text>
					</View>
					<ConsentCloseButton
						label={copy.close}
						onPress={fold}
						parts={parts}
						testID="inth.prefs.cancel"
					/>
				</View>
			</ConsentSurfaceHeader>
			<View style={parts.tabBand}>
				<View
					accessibilityRole="tablist"
					style={parts.tabList}
				>
					{tabs.map((entry) => {
						const active = entry.value === tab;
						return (
							<Pressable
								accessibilityLabel={entry.label}
								accessibilityRole="tab"
								accessibilityState={{ selected: active }}
								key={entry.value}
								onPress={() => {
									unfold(entry.value);
								}}
								style={[
									parts.tab,
									active && { backgroundColor: theme.colors.surface },
								]}
								testID={`consent-iab-tab-${entry.value}`}
							>
								<Text
									style={[
										parts.tabLabel,
										active && { color: theme.colors.text },
									]}
								>
									{entry.label}
								</Text>
							</Pressable>
						);
					})}
				</View>
			</View>
			<ConsentSurfaceBody testID="inth.prefs.body">
				{tab === 'vendors' ? (
					<>
						{vendorList(copy.iabVendors, registered, 'iab')}
						{vendorList(copy.customPartners, custom, 'custom')}
						<AdTechProviders
							copy={copy}
							editable={editable}
							isOn={selection.adTechProvider}
							onToggle={(id, value) => {
								iab?.setAdTechProviderConsent(id, value);
							}}
							parts={parts}
							providers={adTechProviders}
							theme={theme}
						/>
					</>
				) : (
					<>
						{model.consentRows.map((row) =>
							row.kind === 'stack' ? (
								<ConsentIabStackRow
									copy={copy}
									key={row.testId}
									onTogglePurpose={(id, value) => {
										iab?.setPurposeConsent(id, value);
									}}
									parts={parts}
									stack={row}
									theme={theme}
									values={selection.purposeConsents}
								/>
							) : (
								<ConsentIabPurposeRow
									copy={copy}
									key={row.testId}
									onToggle={(value) => {
										if (row.toggle === 'special-feature') {
											iab?.setSpecialFeatureOptIn(row.id, value);
											return;
										}
										iab?.setPurposeConsent(row.id, value);
									}}
									parts={parts}
									row={row}
									selected={
										row.toggle === 'special-feature'
											? selection.specialFeature(row.id)
											: (selection.purposeConsents[row.id] ?? false)
									}
									theme={theme}
								/>
							)
						)}
						<ConsentIabLockedSection
							copy={copy}
							parts={parts}
							rows={model.essentialRows}
							theme={theme}
							vendorCount={model.essentialPartnerCount}
						/>
						<ConsentIabFeatureSection
							copy={copy}
							parts={parts}
							rows={model.featureRows}
							standardText={model.featuresStandardText}
							theme={theme}
						/>
					</>
				)}
				{storageDays === null ? null : (
					<Text style={parts.description}>
						{copy.consentStorage.replace('{days}', String(storageDays))}
					</Text>
				)}
			</ConsentSurfaceBody>
			<ConsentSurfaceFooter>
				{failure}
				{decisions}
				{editable ? (
					<ConsentButton
						disabled={busy}
						label={copy.saveSettings}
						onPress={() => {
							void write(() => iab.save());
						}}
						parts={parts}
						testID="consent-iab-save"
					/>
				) : null}
			</ConsentSurfaceFooter>
		</>
	);
};
