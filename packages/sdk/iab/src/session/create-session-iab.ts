/**
 * IAB TCF 2.4 store, `__tcfapi` CMP API, and vendor gate check for a
 * contract-2 policy-packs consent session.
 *
 * Holds all TCF purpose, vendor, legitimate-interest, special-feature, and
 * Additional Consent choices in its own store rather than on the contract-1
 * kernel (`kernel.getSnapshot().iab` / `kernel.set.iab`). Restores from
 * `session.adapterRecords['iab-tcf']`, discards when the engine drops the
 * record, narrows reads against `session.gates`, and sends TC/AC strings as
 * adapter records on every press or save.
 */

import type {
	AdditionalConsentConfig,
	AdTechProvider,
	CMPApi,
	CMPApiConfig,
	ConsentKernel,
	DisplayStatus,
	GlobalVendorList,
	IABGateNeeds,
	KernelIABState,
	NonIABVendor,
	PublisherRestriction,
	TCFConsentData,
} from '@inth/sdk-core';
import {
	applyPublisherRestrictionsToGVL,
	onKernelSession,
	registerIABControls,
} from '@inth/sdk-core/iab-support';
import type { KernelIABControls } from '@inth/sdk-core/iab-support';
import type { ConsentSession } from '@inth/sdk-core/session';
import {
	AD_TECH_PROVIDER_PURPOSES,
	CONSENT_ONLY_PURPOSES,
	permittedLegitimateInterestPurposes,
} from '@inth/sdk-schema/types';
import type { V3AdapterRecord } from '@inth/sdk-schema/v3';

import type { IABHandle } from '../index';
import { decodeAdditionalConsent } from '../tcf/additional-consent-codec.model';
import { additionalConsentFor } from '../tcf/additional-consent-for.model';
import { fetchAdTechProviders } from '../tcf/additional-consent.api';
import { CMP_VERSION_NUMBER } from '../tcf/cmp-defaults.model';
import { isValidCmpId } from '../tcf/cmp-id.model';
import { createCMPApi } from '../tcf/create-cmp-api';
import { fetchGVL } from '../tcf/fetch-gvl.api';
import { narrowGVLToVendors } from '../tcf/gvl-narrowing.model';
import {
	destroyIABStub as destroyStub,
	initializeIABStub,
} from '../tcf/initialize-iab-stub';
import {
	copyPublisherRestrictionInput,
	sameListedRestrictions,
	validatePublisherRestrictions,
} from '../tcf/publisher-restrictions.model';
import {
	generateTCString,
	resolveIsServiceSpecific,
} from '../tcf/tc-string.model';
import { buildSessionDraftFromPurposes } from './category-mapping.model';
import { evaluateTcfVendorNeeds } from './evaluate-vendor-needs.model';
import type { ConfirmedTcfSignals } from './evaluate-vendor-needs.model';
import {
	narrowAdditionalConsent,
	narrowStoredTCString,
	narrowTCFConsentData,
	pruneAdditionalConsent,
} from './narrow-tc-data.model';
import { registerSessionTCFReader } from './session-tcf-registry';
import { findTcfAdapter } from './tcf-adapter-options.model';
import type { PolicyTcfAdapterOptions } from './tcf-adapter-options.model';

/** Options for {@link createSessionIAB}. */
export interface CreateSessionIABOptions {
	/** Direct policy-packs session (omit when mounting via `kernel`). */
	session?: ConsentSession;
	/** Contract-2 kernel whose session will be attached once `init()` creates it. */
	kernel?: ConsentKernel;
	/** Fallback CMP ID when the resolved policy carries no `iab-tcf` adapter. */
	cmpId?: number;
	cmpVersion?: number;
	vendors?: number[];
	customVendors?: NonIABVendor[];
	additionalConsent?: AdditionalConsentConfig;
	publisherCountryCode?: string;
	isServiceSpecific?: boolean;
	publisherRestrictions?: PublisherRestriction[];
	gvl?: GlobalVendorList | null;
	gvlUrl?: string;
}

const OUTSIDE_TCF_GVL: GlobalVendorList = {
	features: {},
	gvlSpecificationVersion: 3,
	lastUpdated: '',
	purposes: {},
	specialFeatures: {},
	specialPurposes: {},
	stacks: {},
	tcfPolicyVersion: 4,
	vendorListVersion: 0,
	vendors: {},
};

const distinctCustomVendors = function distinctCustomVendors(
	vendors: readonly NonIABVendor[] | undefined
): NonIABVendor[] {
	if (!vendors?.length) {
		return [];
	}
	const seen = new Set<string>();
	const out: NonIABVendor[] = [];
	for (const vendor of vendors) {
		const id = String(vendor.id);
		if (!seen.has(id)) {
			seen.add(id);
			out.push(vendor);
		}
	}
	return out;
};

const adTechProviderPurposes = (
	providers: readonly AdTechProvider[] | undefined
): readonly number[] => (providers?.length ? AD_TECH_PROVIDER_PURPOSES : []);

const defaultDraftFromGvl = function defaultDraftFromGvl(
	gvl: GlobalVendorList,
	restrictions: readonly PublisherRestriction[],
	customVendors: readonly NonIABVendor[],
	adTechProviders: readonly AdTechProvider[] | undefined
): Pick<
	KernelIABState,
	| 'adTechProviderConsents'
	| 'purposeConsents'
	| 'purposeLegitimateInterests'
	| 'specialFeatureOptIns'
	| 'vendorConsents'
	| 'vendorLegitimateInterests'
> {
	const vendors = [
		...Object.values(
			applyPublisherRestrictionsToGVL(gvl, restrictions).vendors
		),
		...customVendors,
	];
	const liPurposes = new Set(
		vendors.flatMap((v) =>
			permittedLegitimateInterestPurposes(v.legIntPurposes)
		)
	);
	const purposeConsents: Record<number, boolean> = {};
	const purposeLegitimateInterests: Record<number, boolean> = {};
	for (const id of Object.keys(gvl.purposes ?? {}).map(Number)) {
		purposeConsents[id] = false;
		purposeLegitimateInterests[id] = liPurposes.has(id);
	}
	const specialFeatureOptIns: Record<number, boolean> = {};
	for (const id of Object.keys(gvl.specialFeatures ?? {}).map(Number)) {
		specialFeatureOptIns[id] = false;
	}
	const vendorConsents: Record<string, boolean> = {};
	const vendorLegitimateInterests: Record<string, boolean> = {};
	for (const vendor of vendors) {
		const key = String(vendor.id);
		vendorConsents[key] = false;
		vendorLegitimateInterests[key] =
			permittedLegitimateInterestPurposes(vendor.legIntPurposes).length > 0;
	}
	const adTechProviderConsents: Record<string, boolean> = Object.fromEntries(
		(adTechProviders ?? []).map((p) => [String(p.id), false])
	);
	return {
		adTechProviderConsents,
		purposeConsents,
		purposeLegitimateInterests,
		specialFeatureOptIns,
		vendorConsents,
		vendorLegitimateInterests,
	};
};

const buildBlanketDraft = function buildBlanketDraft(
	gvl: GlobalVendorList,
	value: boolean,
	restrictions: readonly PublisherRestriction[],
	customVendors: readonly NonIABVendor[],
	adTechProviders: readonly AdTechProvider[] | undefined
): Pick<
	KernelIABState,
	| 'adTechProviderConsents'
	| 'purposeConsents'
	| 'purposeLegitimateInterests'
	| 'specialFeatureOptIns'
	| 'vendorConsents'
	| 'vendorLegitimateInterests'
> {
	const vendors = [
		...Object.values(
			applyPublisherRestrictionsToGVL(gvl, restrictions).vendors
		),
		...customVendors,
	];
	const consentPurposes = new Set([
		...vendors.flatMap((v) => v.purposes ?? []),
		...adTechProviderPurposes(adTechProviders),
	]);
	const liPurposes = new Set(
		vendors.flatMap((v) =>
			permittedLegitimateInterestPurposes(v.legIntPurposes)
		)
	);
	const declaredFeatures = new Set(
		vendors.flatMap((v) => v.specialFeatures ?? [])
	);
	const purposeConsents: Record<number, boolean> = {};
	const purposeLegitimateInterests: Record<number, boolean> = {};
	for (const id of Object.keys(gvl.purposes ?? {}).map(Number)) {
		purposeConsents[id] = value && consentPurposes.has(id);
		purposeLegitimateInterests[id] = value && liPurposes.has(id);
	}
	const specialFeatureOptIns: Record<number, boolean> = {};
	for (const id of Object.keys(gvl.specialFeatures ?? {}).map(Number)) {
		specialFeatureOptIns[id] = value && declaredFeatures.has(id);
	}
	const vendorConsents: Record<string, boolean> = Object.fromEntries(
		vendors.map((v) => [String(v.id), value && v.purposes.length > 0])
	);
	const vendorLegitimateInterests: Record<string, boolean> = Object.fromEntries(
		vendors.map((v) => [
			String(v.id),
			value && permittedLegitimateInterestPurposes(v.legIntPurposes).length > 0,
		])
	);
	const adTechProviderConsents: Record<string, boolean> = Object.fromEntries(
		(adTechProviders ?? []).map((p) => [String(p.id), value])
	);
	return {
		adTechProviderConsents,
		purposeConsents,
		purposeLegitimateInterests,
		specialFeatureOptIns,
		vendorConsents,
		vendorLegitimateInterests,
	};
};

const gatesSignature = (session: ConsentSession): string => {
	const parts: string[] = [];
	for (const [key, gate] of session.gates) {
		parts.push(`${key}:${gate.open ? '1' : '0'}`);
	}
	return parts.sort().join('|');
};

const applyControlTargets = (
	mark: (key: string, open: boolean) => void,
	targets:
		| { purposes?: readonly string[]; operations?: readonly string[] }
		| undefined,
	open: boolean
): void => {
	for (const q of targets?.purposes ?? []) {
		mark(`purpose:${q}`, open);
	}
	for (const op of targets?.operations ?? []) {
		mark(op, open);
	}
};

const applyDraftToPredicted = (
	mark: (key: string, open: boolean) => void,
	policy: ConsentSession['policy'],
	customDraft: ReadonlyMap<string, boolean>
): void => {
	for (const [id, value] of customDraft) {
		mark(id, value);
		if (!id.startsWith('purpose:') || !policy) {
			continue;
		}
		const purpose = id.slice(
			'purpose:'.length
		) as keyof typeof policy.grantGranularity;
		if (policy.grantGranularity[purpose] !== 'operation') {
			continue;
		}
		for (const op of policy.operations) {
			if (!op.synthetic && op.purposes.includes(purpose)) {
				mark(op.key, value);
			}
		}
	}
};

const predictPostSaveGates = function predictPostSaveGates(
	session: ConsentSession,
	blanket: 'accept' | 'reject' | null,
	customDraft: ReadonlyMap<string, boolean>
) {
	const predicted = new Map(session.gates);
	const mark = (key: string, open: boolean) => {
		predicted.set(key, { nextChangeAt: null, open, reasons: [] });
	};
	const env = session.envelope;
	const acceptControl = env?.controls.find((c) => c.kind === 'accept-all');
	if (blanket === 'accept' && acceptControl) {
		applyControlTargets(mark, acceptControl.grants, true);
		return predicted;
	}
	const rejectControl = env?.controls.find((c) => c.kind === 'reject-all');
	if (blanket === 'reject' && rejectControl) {
		applyControlTargets(mark, rejectControl.refuses, false);
		return predicted;
	}
	applyDraftToPredicted(mark, session.policy, customDraft);
	return predicted;
};

const toConfirmedSignals = (
	consentData: TCFConsentData
): ConfirmedTcfSignals => ({
	publisherRestrictions: consentData.publisherRestrictions,
	purposeConsents: { ...consentData.purposeConsents },
	purposeLegitimateInterests: { ...consentData.purposeLegitimateInterests },
	specialFeatureOptIns: { ...consentData.specialFeatureOptIns },
	vendorConsents: { ...consentData.vendorConsents },
	vendorLegitimateInterests: { ...consentData.vendorLegitimateInterests },
});

const resolveVendorAllowlist = (
	fromAdapter: readonly number[] | undefined,
	fromOptions: readonly number[] | undefined
): number[] | undefined => {
	if (fromAdapter) {
		return [...fromAdapter];
	}
	return fromOptions ? [...fromOptions] : undefined;
};

const consentLanguageOf = (session: ConsentSession | null): string => {
	const raw = session?.view?.wording.language ?? 'en';
	const two = raw.slice(0, 2).toUpperCase();
	return /^[A-Z]{2}$/u.test(two) ? two : 'EN';
};

/**
 * Creates a TCF store, `__tcfapi` implementation, and vendor check on a
 * contract-2 consent session.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Cohesive lifecycle for session TCF store, __tcfapi, and vendor check.
export const createSessionIAB = function createSessionIAB(
	options: CreateSessionIABOptions
): IABHandle {
	const isServiceSpecific = resolveIsServiceSpecific(options.isServiceSpecific);
	const customVendors = distinctCustomVendors(options.customVendors);
	const listeners = new Set<() => void>();

	let disposed = false;
	let session: ConsentSession | null = options.session ?? null;
	let cmpApi: CMPApi | null = null;
	let cmpApiKey = '';
	/** The display status last given to a CMP API, and which API it was. */
	let displayStatus: DisplayStatus | null = null;
	let displayStatusOn: CMPApi | null = null;
	let tcfAdapter: PolicyTcfAdapterOptions | null = null;
	let activeCmpId = isValidCmpId(options.cmpId) ? options.cmpId : 0;
	let activeCmpVersion = options.cmpVersion ?? CMP_VERSION_NUMBER;
	let activePublisherCountryCode = options.publisherCountryCode ?? 'US';
	let activeVendors = options.vendors ? [...options.vendors] : undefined;
	let activeRestrictions: PublisherRestriction[] = options.publisherRestrictions
		? (copyPublisherRestrictionInput(
				options.publisherRestrictions
			) as PublisherRestriction[])
		: [];
	let activeAdditionalConsent = options.additionalConsent;

	let baseGvl: GlobalVendorList | null = options.gvl ?? null;
	let narrowedGvl: GlobalVendorList | null = null;
	let adTechProviders: AdTechProvider[] | undefined;
	let confirmed: ConfirmedTcfSignals | null = null;
	let confirmedTcString = '';
	let confirmedAddtlConsent: string | undefined;
	let pendingBlanket: 'accept' | 'reject' | null = null;
	let lastSyncKey = '';
	let syncSeq = 0;
	let saving = 0;
	let deferredSync = false;
	/** The stored TC string the visitor was last asked again about. */
	let askedAgainFor = '';
	/**
	 * This handle opened the banner for changed restrictions. The session owes
	 * no prompt, so nothing else closes it: the next save does.
	 */
	let openedForRestrictions = false;
	let activeSync: Promise<void> = Promise.resolve();
	let unregisterVendorCheck: (() => void) | null = null;
	let unregisterReader: (() => void) | null = null;
	let unsubscribeSession: (() => void) | null = null;
	let unsubscribeKernelSession: (() => void) | null = null;
	let unsubscribeKernel: (() => void) | null = null;

	let readyResolve: (() => void) | null = null;
	let readyReject: ((error: unknown) => void) | null = null;
	let readySettled = false;
	const readyPromise = new Promise<void>((resolve, reject) => {
		readyResolve = resolve;
		readyReject = reject;
	});
	// Prevent unhandled rejection when caller does not await `whenReady()`.
	void (async () => {
		try {
			await readyPromise;
		} catch {
			// Observed by callers awaiting `whenReady()`.
		}
	})();

	const settleReady = (error?: unknown): void => {
		if (readySettled) {
			return;
		}
		readySettled = true;
		if (error === undefined) {
			readyResolve?.();
		} else {
			readyReject?.(error);
		}
	};

	let store: KernelIABState = {
		adTechProviderConsents: {},
		adTechProviders: undefined,
		authority: null,
		cmpId: activeCmpId || null,
		customVendors,
		enabled: false,
		gvl: null,
		publisherRestrictions: activeRestrictions,
		purposeConsents: {},
		purposeLegitimateInterests: {},
		specialFeatureOptIns: {},
		tcString: null,
		vendorConsents: {},
		vendorLegitimateInterests: {},
	};

	const emit = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};

	const patchStore = (patch: Partial<KernelIABState>): void => {
		store = { ...store, ...patch };
		emit();
	};

	const updateVendorCheck = (): void => {
		unregisterVendorCheck?.();
		unregisterVendorCheck = null;
		if (!session || !tcfAdapter) {
			return;
		}
		const currentConfirmed = confirmed;
		const currentGvl = narrowedGvl;
		const check = (needs: IABGateNeeds): boolean => {
			if (!currentConfirmed) {
				return false;
			}
			return evaluateTcfVendorNeeds(needs, currentConfirmed, currentGvl);
		};
		unregisterVendorCheck = session.registerIABVendorCheck(check);
	};

	const currentDisplayStatus = (): DisplayStatus => {
		if (!tcfAdapter || !session) {
			return 'hidden';
		}
		if (options.kernel) {
			const ui = options.kernel.getSnapshot().activeUI;
			return ui === 'banner' || ui === 'dialog' ? 'visible' : 'hidden';
		}
		return session.firstLayer === 'choice' &&
			session.dismissed?.policy !== session.view?.hashes.policy
			? 'visible'
			: 'hidden';
	};

	/**
	 * Tells the CMP API the display status when it changed. The API announces
	 * `cmpuishown` on every `visible` it is given, so repeating an unchanged
	 * status would re-announce it on every notification while the UI is open,
	 * and after a withdrawal.
	 */
	const publishDisplayStatus = (): void => {
		if (!cmpApi) {
			return;
		}
		const next = currentDisplayStatus();
		if (displayStatusOn === cmpApi && displayStatus === next) {
			return;
		}
		displayStatusOn = cmpApi;
		displayStatus = next;
		cmpApi.setDisplayStatus(next);
	};

	const ensureCmpApi = (applies: boolean, gvl: GlobalVendorList): void => {
		const key = `${activeCmpId}|${activeCmpVersion}|${activePublisherCountryCode}|${applies ? '1' : '0'}`;
		if (cmpApi && cmpApiKey === key) {
			return;
		}
		if (cmpApi) {
			cmpApi.destroy();
			cmpApi = null;
		}
		const config: CMPApiConfig & { publisherCountryCode?: string } = {
			cmpId: applies ? activeCmpId : activeCmpId || 0,
			cmpVersion: activeCmpVersion,
			gdprApplies: applies,
			getAddtlConsent: (tc) =>
				tc && tc === confirmedTcString ? confirmedAddtlConsent : undefined,
			gvl,
			publisherCountryCode: activePublisherCountryCode,
		};
		cmpApi = createCMPApi(config);
		cmpApiKey = key;
	};

	const loadVendorList = async (): Promise<GlobalVendorList | null> => {
		if (options.gvl === null) {
			return null;
		}
		if (!baseGvl) {
			baseGvl = await fetchGVL(
				activeVendors,
				options.gvlUrl ? { endpoint: options.gvlUrl } : undefined
			);
		}
		if (!baseGvl) {
			return null;
		}
		return activeVendors?.length
			? narrowGVLToVendors(baseGvl, activeVendors)
			: baseGvl;
	};

	const loadAdditionalProviders = (): Promise<AdTechProvider[] | undefined> => {
		if (!activeAdditionalConsent?.providers.length) {
			return Promise.resolve(undefined);
		}
		return fetchAdTechProviders(
			activeAdditionalConsent.providers,
			activeAdditionalConsent.url
		);
	};

	const applyAdapterConfig = (adapter: PolicyTcfAdapterOptions): void => {
		activeCmpId = adapter.cmpId;
		activeCmpVersion =
			adapter.cmpVersion ?? options.cmpVersion ?? CMP_VERSION_NUMBER;
		activePublisherCountryCode =
			adapter.publisherCountryCode ?? options.publisherCountryCode ?? 'US';
		activeVendors = resolveVendorAllowlist(adapter.vendors, options.vendors);
		const rawRestrictions =
			adapter.publisherRestrictions ?? options.publisherRestrictions;
		activeRestrictions = rawRestrictions
			? (copyPublisherRestrictionInput(
					rawRestrictions
				) as PublisherRestriction[])
			: [];
		activeAdditionalConsent =
			adapter.additionalConsent ?? options.additionalConsent;
	};

	const resetToUnconfirmed = (gvl: GlobalVendorList): void => {
		const hadConfirmed = confirmed !== null || confirmedTcString !== '';
		confirmed = null;
		confirmedTcString = '';
		confirmedAddtlConsent = undefined;
		const defaults = defaultDraftFromGvl(
			gvl,
			activeRestrictions,
			customVendors,
			adTechProviders
		);
		patchStore({
			...defaults,
			adTechProviders,
			cmpId: activeCmpId,
			enabled: true,
			gvl,
			publisherRestrictions: activeRestrictions,
			tcString: '',
		});
		updateVendorCheck();
		ensureCmpApi(true, gvl);
		publishDisplayStatus();
		if (hadConfirmed) {
			cmpApi?.updateConsent('', undefined, true);
		}
	};

	/**
	 * Asks again after the publisher restrictions changed, once per stored
	 * string: a visitor who closes the banner is not asked on every sync.
	 * Gates wait for the new save, which closes the banner.
	 */
	const askAgain = (storedTcString: string): void => {
		const { kernel } = options;
		if (!kernel || askedAgainFor === storedTcString) {
			return;
		}
		askedAgainFor = storedTcString;
		if (kernel.getSnapshot().activeUI === 'none') {
			openedForRestrictions = true;
			kernel.set.activeUI('banner');
		}
	};

	/** Closes the banner {@link askAgain} opened, once the new save landed. */
	const closeAskAgain = (): void => {
		if (!openedForRestrictions) {
			return;
		}
		openedForRestrictions = false;
		if (options.kernel?.getSnapshot().activeUI === 'banner') {
			options.kernel.set.activeUI('none');
		}
	};

	const restoreStoredRecord = async (
		current: ConsentSession,
		gvl: GlobalVendorList,
		stored: { output: string; nativeInput: string | null },
		sig: string,
		seq: number
	): Promise<void> => {
		try {
			const narrowed = await narrowStoredTCString(
				stored.output,
				current.gates,
				gvl,
				{
					cmpId: activeCmpId,
					cmpVersion: activeCmpVersion,
					consentLanguage: consentLanguageOf(current),
					publisherCountryCode: activePublisherCountryCode,
				},
				current.policy
			);
			if (disposed || seq !== syncSeq) {
				return;
			}
			// A material change to what the visitor agreed to: the stored
			// string was confirmed under other restrictions.
			const restrictionsChanged = !sameListedRestrictions(
				narrowed.consentData.publisherRestrictions ?? [],
				activeRestrictions,
				gvl.vendors
			);
			if (narrowed.lapsed || restrictionsChanged) {
				// The confirmation no longer stands, so none of it is published:
				// vendor consents, legitimate interest and special features go
				// with the purposes.
				lastSyncKey = sig;
				resetToUnconfirmed(gvl);
				if (restrictionsChanged) {
					askAgain(stored.output);
				}
				settleReady();
				return;
			}
			// A provider Google removed from its list is no longer consented.
			const nextAddtl = pruneAdditionalConsent(
				narrowAdditionalConsent(
					stored.nativeInput ?? undefined,
					narrowed.consentData.purposeConsents
				),
				adTechProviders
			);
			const decodedAc = nextAddtl ? decodeAdditionalConsent(nextAddtl) : null;
			const providerConsents: Record<string, boolean> = Object.fromEntries(
				(adTechProviders ?? []).map((p) => [
					String(p.id),
					decodedAc?.consented.includes(p.id) === true,
				])
			);
			confirmed = toConfirmedSignals(narrowed.consentData);
			confirmedTcString = narrowed.tcString;
			confirmedAddtlConsent = nextAddtl;
			lastSyncKey = sig;

			patchStore({
				adTechProviderConsents: providerConsents,
				adTechProviders,
				cmpId: activeCmpId,
				enabled: true,
				gvl,
				publisherRestrictions: activeRestrictions,
				purposeConsents: { ...narrowed.consentData.purposeConsents },
				purposeLegitimateInterests: {
					...narrowed.consentData.purposeLegitimateInterests,
				},
				specialFeatureOptIns: { ...narrowed.consentData.specialFeatureOptIns },
				tcString: narrowed.tcString,
				vendorConsents: { ...narrowed.consentData.vendorConsents },
				vendorLegitimateInterests: {
					...narrowed.consentData.vendorLegitimateInterests,
				},
			});
			updateVendorCheck();
			ensureCmpApi(true, gvl);
			publishDisplayStatus();
			cmpApi?.updateConsent(narrowed.tcString, undefined, true);
			settleReady();
		} catch {
			if (!disposed && seq === syncSeq) {
				lastSyncKey = sig;
				resetToUnconfirmed(gvl);
				settleReady();
			}
		}
	};

	const applyOutsideTcf = (sig: string): void => {
		lastSyncKey = sig;
		confirmed = null;
		confirmedTcString = '';
		confirmedAddtlConsent = undefined;
		unregisterVendorCheck?.();
		unregisterVendorCheck = null;
		patchStore({
			cmpId: activeCmpId || null,
			enabled: false,
			gvl: null,
			tcString: null,
		});
		ensureCmpApi(false, OUTSIDE_TCF_GVL);
		cmpApi?.updateConsent('', undefined, false);
		settleReady();
	};

	const loadSyncAssets = async (
		seq: number
	): Promise<GlobalVendorList | null> => {
		const gvl = await loadVendorList();
		if (disposed || seq !== syncSeq) {
			return null;
		}
		if (!gvl) {
			patchStore({ enabled: false, gvl: null });
			settleReady();
			return null;
		}
		activeRestrictions = validatePublisherRestrictions(activeRestrictions, {
			gvl,
		});
		adTechProviders = await loadAdditionalProviders();
		return disposed || seq !== syncSeq ? null : gvl;
	};

	const syncSignature = (
		current: ConsentSession,
		adapter: PolicyTcfAdapterOptions | null
	): string => {
		const stored = current.adapterRecords['iab-tcf'];
		return `${adapter ? JSON.stringify(adapter) : 'none'}|${stored?.output ?? ''}|${stored?.nativeInput ?? ''}|${gatesSignature(current)}`;
	};

	const syncFromSession = async (current: ConsentSession): Promise<void> => {
		if (disposed || current.status === 'pending') {
			return;
		}
		if (saving > 0) {
			deferredSync = true;
			return;
		}
		syncSeq += 1;
		const seq = syncSeq;
		const adapter = findTcfAdapter(current.adapters);
		const stored = current.adapterRecords['iab-tcf'];
		const sig = syncSignature(current, adapter);
		if (sig === lastSyncKey && readySettled) {
			publishDisplayStatus();
			return;
		}

		tcfAdapter = adapter;
		if (!adapter) {
			applyOutsideTcf(sig);
			return;
		}

		applyAdapterConfig(adapter);
		let gvl: GlobalVendorList | null;
		try {
			gvl = await loadSyncAssets(seq);
		} catch (error) {
			if (!disposed && seq === syncSeq) {
				settleReady(error);
			}
			return;
		}
		if (!gvl) {
			return;
		}

		narrowedGvl = gvl;
		if (!stored?.output) {
			lastSyncKey = sig;
			resetToUnconfirmed(gvl);
			settleReady();
			return;
		}
		await restoreStoredRecord(current, gvl, stored, sig, seq);
	};

	const scheduleSync = (current: ConsentSession): void => {
		const run = syncFromSession(current);
		activeSync = run;
		void run;
	};

	const attachSession = (attached: ConsentSession): void => {
		if (disposed || (session === attached && unsubscribeSession !== null)) {
			return;
		}
		session = attached;
		unregisterReader = registerSessionTCFReader(attached, {
			getTcString: () => confirmedTcString,
			isReady: () => readySettled && Boolean(narrowedGvl && confirmedTcString),
			subscribe: (listener) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
		});
		unsubscribeSession = attached.subscribe(() => {
			scheduleSync(attached);
		});
		scheduleSync(attached);
	};

	if (typeof window !== 'undefined') {
		initializeIABStub();
	}

	if (session) {
		attachSession(session);
	} else if (options.kernel) {
		unsubscribeKernelSession = onKernelSession(options.kernel, attachSession);
	}

	if (options.kernel) {
		unsubscribeKernel = options.kernel.subscribe(() => {
			if (cmpApi && tcfAdapter) {
				publishDisplayStatus();
			}
		});
	}

	const buildConsentData = (): TCFConsentData => {
		const gvl = narrowedGvl;
		const vendorsDisclosed: Record<string, boolean> = gvl
			? Object.fromEntries(
					Object.keys(gvl.vendors ?? {}).map((id) => [id, true])
				)
			: {};
		return {
			publisherRestrictions: activeRestrictions,
			purposeConsents: { ...store.purposeConsents },
			purposeLegitimateInterests: { ...store.purposeLegitimateInterests },
			specialFeatureOptIns: { ...store.specialFeatureOptIns },
			vendorConsents: { ...store.vendorConsents },
			vendorLegitimateInterests: { ...store.vendorLegitimateInterests },
			vendorsDisclosed,
		};
	};

	const encodeCurrent = (actionAt?: number): Promise<string> => {
		if (!narrowedGvl) {
			return Promise.reject(
				new Error('Cannot generate TC String: GVL is not loaded.')
			);
		}
		return generateTCString(buildConsentData(), narrowedGvl, {
			cmpId: activeCmpId,
			cmpVersion: activeCmpVersion,
			confirmedAt: actionAt,
			consentLanguage: consentLanguageOf(session),
			isServiceSpecific,
			publisherCountryCode: activePublisherCountryCode,
		});
	};

	const commitSessionAction = (
		current: ConsentSession,
		blanket: 'accept' | 'reject' | null,
		customDraft: Map<string, boolean>,
		record: V3AdapterRecord
	) => {
		const controls = current.envelope?.controls ?? [];
		if (blanket === 'accept' && controls.some((c) => c.kind === 'accept-all')) {
			return current.press('accept-all', {
				adapters: [record],
				source: 'banner',
			});
		}
		if (blanket === 'reject' && controls.some((c) => c.kind === 'reject-all')) {
			return current.press('reject-all', {
				adapters: [record],
				source: 'banner',
			});
		}
		return current.save({
			adapters: [record],
			draft: customDraft,
			source: 'dialog',
		});
	};

	const buildCustomDraft = (
		current: ConsentSession,
		purposeConsents: Readonly<Record<number, boolean>>,
		blanket: 'accept' | 'reject' | null
	): Map<string, boolean> => {
		const draft = buildSessionDraftFromPurposes(
			current.envelope,
			purposeConsents
		);
		if (blanket !== null) {
			for (const key of draft.keys()) {
				draft.set(key, blanket === 'accept');
			}
		}
		return draft;
	};

	let unregisterControls: (() => void) | undefined;

	const handle: IABHandle = {
		acceptAll() {
			if (!narrowedGvl) {
				return;
			}
			pendingBlanket = 'accept';
			patchStore(
				buildBlanketDraft(
					narrowedGvl,
					true,
					activeRestrictions,
					customVendors,
					adTechProviders
				)
			);
		},
		get cmpApi() {
			return cmpApi;
		},
		dispose() {
			disposed = true;
			unregisterControls?.();
			unregisterVendorCheck?.();
			unregisterVendorCheck = null;
			unregisterReader?.();
			unregisterReader = null;
			unsubscribeSession?.();
			unsubscribeSession = null;
			unsubscribeKernelSession?.();
			unsubscribeKernelSession = null;
			unsubscribeKernel?.();
			unsubscribeKernel = null;
			listeners.clear();
			if (cmpApi) {
				try {
					cmpApi.destroy();
				} catch {
					// swallow teardown errors
				}
				cmpApi = null;
			}
			if (typeof window !== 'undefined') {
				try {
					destroyStub();
				} catch {
					// swallow teardown errors
				}
			}
		},
		generateTCString: () => encodeCurrent(),
		getState: () => ({ ...store }),
		rejectAll() {
			if (!narrowedGvl) {
				return;
			}
			pendingBlanket = 'reject';
			patchStore(
				buildBlanketDraft(
					narrowedGvl,
					false,
					activeRestrictions,
					customVendors,
					adTechProviders
				)
			);
		},
		async save() {
			await readyPromise;
			await activeSync;
			if (disposed || !session || !narrowedGvl || !tcfAdapter) {
				return;
			}
			const blanket = pendingBlanket;
			pendingBlanket = null;
			const actionAt = Date.now();
			const consentData = buildConsentData();
			const customDraft = buildCustomDraft(
				session,
				consentData.purposeConsents,
				blanket
			);
			const predictedGates = predictPostSaveGates(
				session,
				blanket,
				customDraft
			);
			const saveConsentData = narrowTCFConsentData(
				consentData,
				predictedGates,
				session.policy
			).consentData;

			const tcConfig = {
				cmpId: activeCmpId,
				cmpVersion: activeCmpVersion,
				confirmedAt: actionAt,
				consentLanguage: consentLanguageOf(session),
				isServiceSpecific,
				publisherCountryCode: activePublisherCountryCode,
			};
			const tcString = await generateTCString(
				saveConsentData,
				narrowedGvl,
				tcConfig
			);
			const addtlConsent = adTechProviders?.length
				? additionalConsentFor(
						store.adTechProviderConsents ?? {},
						saveConsentData.purposeConsents
					)
				: undefined;
			const record: V3AdapterRecord = {
				kind: 'iab-tcf',
				nativeInput: addtlConsent ?? null,
				output: tcString,
				version: '1',
			};

			saving += 1;
			syncSeq += 1;
			const previousConfirmed = confirmed;
			try {
				// Publish the candidate confirmed signals before committing so
				// session subscribers (such as the script loader) evaluate the
				// updated vendor check when gates change during the commit.
				confirmed = toConfirmedSignals(saveConsentData);
				updateVendorCheck();
				let result: Awaited<ReturnType<typeof commitSessionAction>>;
				try {
					result = await commitSessionAction(
						session,
						blanket,
						customDraft,
						record
					);
				} catch (error) {
					confirmed = previousConfirmed;
					updateVendorCheck();
					throw error;
				}
				if (!result.ok) {
					confirmed = previousConfirmed;
					updateVendorCheck();
					throw new Error('Unable to save IAB preferences.');
				}
				if (disposed) {
					return;
				}

				const postNarrowed = narrowTCFConsentData(
					saveConsentData,
					session.gates,
					session.policy
				);
				const finalTcString = postNarrowed.narrowed
					? await generateTCString(
							postNarrowed.consentData,
							narrowedGvl,
							tcConfig
						)
					: tcString;
				if (disposed) {
					return;
				}
				const finalAddtl = narrowAdditionalConsent(
					addtlConsent,
					postNarrowed.consentData.purposeConsents
				);
				confirmed = toConfirmedSignals(postNarrowed.consentData);
				confirmedTcString = finalTcString;
				confirmedAddtlConsent = finalAddtl;

				patchStore({
					purposeConsents: { ...postNarrowed.consentData.purposeConsents },
					tcString: finalTcString,
				});
				updateVendorCheck();
				lastSyncKey = syncSignature(session, tcfAdapter);
				ensureCmpApi(true, narrowedGvl);
				publishDisplayStatus();
				cmpApi?.updateConsent(finalTcString, postNarrowed.consentData, true);
				closeAskAgain();
			} finally {
				saving -= 1;
				if (saving === 0 && deferredSync && !disposed && session) {
					deferredSync = false;
					scheduleSync(session);
				}
			}
		},
		setAdTechProviderConsent(id, value) {
			pendingBlanket = null;
			const key = String(id);
			const current = store.adTechProviderConsents ?? {};
			if (current[key] === value) {
				return;
			}
			patchStore({
				adTechProviderConsents: { ...current, [key]: value },
			});
		},
		setPurposeConsent(id, value) {
			pendingBlanket = null;
			patchStore({
				purposeConsents: { ...store.purposeConsents, [id]: value },
			});
		},
		setPurposeLegitimateInterest(id, value) {
			if (value && CONSENT_ONLY_PURPOSES.includes(id)) {
				return;
			}
			pendingBlanket = null;
			patchStore({
				purposeLegitimateInterests: {
					...store.purposeLegitimateInterests,
					[id]: value,
				},
			});
		},
		setPurposeObjection(id, objected) {
			if (!objected && CONSENT_ONLY_PURPOSES.includes(id)) {
				return;
			}
			pendingBlanket = null;
			const allowed = !objected;
			const nextPurposes = {
				...store.purposeLegitimateInterests,
				[id]: allowed,
			};
			const nextVendors = { ...store.vendorLegitimateInterests };
			if (narrowedGvl) {
				const effective = applyPublisherRestrictionsToGVL(
					narrowedGvl,
					activeRestrictions
				);
				for (const vendor of [
					...Object.values(effective.vendors),
					...customVendors,
				]) {
					const liPurposes = permittedLegitimateInterestPurposes(
						vendor.legIntPurposes
					);
					if (liPurposes.includes(id)) {
						nextVendors[String(vendor.id)] = allowed;
					}
				}
			}
			patchStore({
				purposeLegitimateInterests: nextPurposes,
				vendorLegitimateInterests: nextVendors,
			});
		},
		setSpecialFeatureOptIn(id, value) {
			pendingBlanket = null;
			patchStore({
				specialFeatureOptIns: { ...store.specialFeatureOptIns, [id]: value },
			});
		},
		setVendorConsent(id, value) {
			pendingBlanket = null;
			patchStore({
				vendorConsents: { ...store.vendorConsents, [String(id)]: value },
			});
		},
		setVendorLegitimateInterest(id, value) {
			pendingBlanket = null;
			const key = String(id);
			if (value) {
				const custom = customVendors.find((v) => String(v.id) === key);
				if (
					custom &&
					permittedLegitimateInterestPurposes(custom.legIntPurposes).length ===
						0
				) {
					return;
				}
			}
			patchStore({
				vendorLegitimateInterests: {
					...store.vendorLegitimateInterests,
					[key]: value,
				},
			});
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		whenReady: async () => {
			await readyPromise;
			await activeSync;
		},
	};

	if (options.kernel) {
		const controls: KernelIABControls & {
			getState: () => Readonly<KernelIABState>;
			subscribe: (listener: () => void) => () => void;
		} = {
			acceptAll: () => handle.acceptAll(),
			getState: () => ({ ...store }),
			rejectAll: () => handle.rejectAll(),
			save: () => handle.save(),
			setAdTechProviderConsent: (id, value) =>
				handle.setAdTechProviderConsent(id, value),
			setPurposeConsent: (id, value) => handle.setPurposeConsent(id, value),
			setPurposeLegitimateInterest: (id, value) =>
				handle.setPurposeLegitimateInterest(id, value),
			setSpecialFeatureOptIn: (id, value) =>
				handle.setSpecialFeatureOptIn(id, value),
			setVendorConsent: (id, value) => handle.setVendorConsent(id, value),
			setVendorLegitimateInterest: (id, value) =>
				handle.setVendorLegitimateInterest(id, value),
			subscribe: (listener) => {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			},
			whenReady: () => handle.whenReady(),
		};
		unregisterControls = registerIABControls(options.kernel, controls);
	}

	return handle;
};
