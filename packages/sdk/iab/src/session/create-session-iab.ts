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
	wakeKernelSession,
} from '@inth/sdk-core/iab-support';
import type {
	IABSaveContext,
	KernelIABControls,
} from '@inth/sdk-core/iab-support';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { FSMSnapshot, StateScope } from '@inth/sdk-core/runtime/fsm';
import { consentMaxDaysFromPolicy } from '@inth/sdk-core/session';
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
	PublisherRestrictionError,
	sameListedRestrictions,
	validatePublisherRestrictions,
} from '../tcf/publisher-restrictions.model';
import { generateTCString } from '../tcf/tc-string.model';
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
	publisherRestrictions?: PublisherRestriction[];
	gvl?: GlobalVendorList | null;
	gvlUrl?: string;
}

/** What a save fixes at the click, before it waits for anything. */
interface SaveClick {
	/** When the visitor confirmed, on the page clock. */
	at: number;
	/** The visitor's selections as they stood, by revision. */
	revision: number;
	/** The session's clear count, `undefined` before it has a policy. */
	resets: number | undefined;
	/** Whether the save has to wait for the ad tech provider list. */
	awaitingProviders: boolean;
	/** The providers listed at the click, when the list was still loading. */
	shownProviders: ReadonlySet<string> | null;
	/**
	 * Who the save is by, when software made or prepared it (the consent
	 * tools for AI agents): the session records the act as theirs.
	 */
	by: { by?: 'agent'; preparedBy?: 'agent' };
}

/** The act options a save's `context` asks for. */
const attributionOf = function attributionOf(
	context: IABSaveContext | undefined
): SaveClick['by'] {
	if (context?.actor === 'agent') {
		return { by: 'agent' };
	}
	return context?.preparedBy === 'agent' ? { preparedBy: 'agent' } : {};
};

const CLEARED_MESSAGE = 'IAB action cancelled: consent was cleared.';
const SELECTIONS_CHANGED_MESSAGE =
	'IAB action cancelled: selections changed while loading ad tech providers.';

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

/** Collisions already reported, so each logs once per page. */
const reportedCollisions = new Set<string>();

/**
 * The custom vendors whose ids no registered vendor in `gvl` uses. A custom
 * vendor and a registered one share the choice maps and the TC string's
 * vendor vectors by id, so a custom vendor with a registered vendor's id is
 * dropped: the registered vendor is the one a TCF signal can name.
 */
const withoutRegisteredIds = function withoutRegisteredIds(
	customVendors: readonly NonIABVendor[],
	gvl: GlobalVendorList
): NonIABVendor[] {
	const registered = gvl.vendors ?? {};
	return customVendors.filter((vendor) => {
		const id = String(vendor.id);
		if (!Object.hasOwn(registered, id)) {
			return true;
		}
		const key = `${id}:${vendor.name}`;
		if (!reportedCollisions.has(key)) {
			reportedCollisions.add(key);
			// oxlint-disable-next-line no-console -- A site owner needs to see why their vendor is missing.
			console.error(
				`[inth] Custom vendor "${vendor.name}" (id ${id}) is ignored: the Global Vendor List has a registered vendor with id ${id}. Give each custom vendor an id no registered vendor uses, such as a string.`
			);
		}
		return false;
	});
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
		const reasons = gate.reasons
			.map((reason) => reason.kind)
			.sort()
			.join(',');
		parts.push(`${key}:${gate.open ? '1' : '0'}:${reasons}`);
	}
	return parts.sort().join('|');
};

/** Gate reasons that restrict an otherwise standing consent grant. */
const RESTRICTION_ONLY_REASONS: ReadonlySet<string> = new Set([
	'right-exercised',
	'signal-active',
]);

/**
 * Whether the session holds standing non-necessary consent while owing no
 * first-layer choice prompt. When an `iab-tcf` adapter record is absent in
 * that state (for example after a cross-hostname bare opt-out wiped the
 * record), the IAB module must ask again instead of withdrawing silently.
 */
const hasStandingNonNecessaryConsent = (current: ConsentSession): boolean => {
	if (
		current.firstLayer === 'choice' ||
		current.externalPermissions !== null ||
		current.gateInput === null ||
		current.gateInput.hold !== null ||
		current.policy === null
	) {
		return false;
	}
	const consentOperations = new Set<string>();
	for (const constraint of current.policy.constraints) {
		if (
			constraint.requirement === 'consent' &&
			constraint.purpose !== 'necessary'
		) {
			consentOperations.add(constraint.operation);
		}
	}
	for (const key of consentOperations) {
		const gate = current.gates.get(key);
		if (!gate) {
			continue;
		}
		if (
			gate.open ||
			(gate.reasons.length > 0 &&
				gate.reasons.every((reason) =>
					RESTRICTION_ONLY_REASONS.has(reason.kind)
				))
		) {
			return true;
		}
	}
	return false;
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

interface ReadinessContext {
	/** The session the running or next sync reads. */
	session: ConsentSession | null;
	/** Bumped to start a sync over; an outcome of an older run is dropped. */
	run: number;
	/** Why the last sync failed, in `failed`. */
	error: unknown;
	/**
	 * A deterministic error, such as an unsupported publisher restriction,
	 * that failed the first sync: readiness rejects with it for good.
	 */
	rejection: unknown;
	/** Saves committing, in `saving`. */
	saves: number;
	/** Whether a sync was asked for while saving. */
	deferred: boolean;
}

type ReadinessEvent =
	| { type: 'sync'; session: ConsentSession }
	| { type: 'synced'; run: number }
	| { type: 'outside'; run: number }
	| { type: 'fail'; run: number; error: unknown; permanent: boolean }
	| { type: 'save' }
	| { type: 'saved' }
	| { type: 'dispose' };

type ReadinessState =
	| 'disposed'
	| 'failed'
	| 'outsideTcf'
	| 'ready'
	| 'saving'
	| 'syncing'
	| 'unsynced';

const startSync = ({
	context,
	event,
}: {
	context: ReadinessContext;
	event: { session: ConsentSession };
}): { context: Partial<ReadinessContext>; target: 'syncing' } => ({
	context: { run: context.run + 1, session: event.session },
	target: 'syncing',
});

/** A session change while a sync runs starts it over. */
const restartSync = ({
	context,
	event,
}: {
	context: ReadinessContext;
	event: { session: ConsentSession };
}): { context: Partial<ReadinessContext> } => ({
	context: { run: context.run + 1, session: event.session },
});

/** An outcome of the current run moves to `target`; an older run's is dropped. */
const outcome =
	(target: 'outsideTcf' | 'ready') =>
	({
		context,
		event,
	}: {
		context: ReadinessContext;
		event: { run: number };
	}): { target: 'outsideTcf' | 'ready' } | undefined =>
		event.run === context.run ? { target } : undefined;

const failed = ({
	context,
	event,
}: {
	context: ReadinessContext;
	event: { run: number; error: unknown };
}): { context: Partial<ReadinessContext>; target: 'failed' } | undefined =>
	event.run === context.run
		? { context: { error: event.error }, target: 'failed' }
		: undefined;

const startSave = ({
	context,
}: {
	context: ReadinessContext;
}): { context: Partial<ReadinessContext>; target: 'saving' } => ({
	context: { saves: context.saves + 1 },
	target: 'saving',
});

const toDisposed = { target: 'disposed' } as const;

/**
 * Readiness of one handle: whether its vendor list, stored state and CMP
 * API are set up for the session.
 *
 * - `unsynced`: no sync has finished yet. The first runs here.
 * - `syncing`: a later sync runs. A new session change starts it over.
 * - `ready`: set up for a policy that uses TCF.
 * - `outsideTcf`: the policy does not use TCF, or there is no vendor list.
 * - `failed`: the last sync could not load its assets. A new sync, or a
 *   new wait for readiness, tries again, unless `rejection` is set.
 * - `saving`: saves are committing. A sync asked for meanwhile waits for
 *   the last of them.
 * - `disposed`: nothing runs.
 */
const readinessMachine = createFSM<
	ReadinessContext,
	ReadinessEvent,
	Record<ReadinessState, unknown>
>({
	context: {
		deferred: false,
		error: undefined,
		rejection: undefined,
		run: 0,
		saves: 0,
		session: null,
	},
	initial: 'unsynced',
	states: {
		disposed: {},
		failed: {
			on: { dispose: toDisposed, save: startSave, sync: startSync },
		},
		outsideTcf: {
			on: { dispose: toDisposed, save: startSave, sync: startSync },
		},
		ready: {
			on: { dispose: toDisposed, save: startSave, sync: startSync },
		},
		saving: {
			on: {
				dispose: toDisposed,
				save: startSave,
				saved: ({ context }) => {
					if (context.saves > 1) {
						return { context: { saves: context.saves - 1 } };
					}
					return context.deferred
						? {
								context: { deferred: false, run: context.run + 1, saves: 0 },
								target: 'syncing',
							}
						: { context: { saves: 0 }, target: 'ready' };
				},
				sync: ({ event }) => ({
					context: { deferred: true, session: event.session },
				}),
			},
		},
		syncing: {
			on: {
				dispose: toDisposed,
				fail: failed,
				outside: outcome('outsideTcf'),
				save: startSave,
				sync: restartSync,
				synced: outcome('ready'),
			},
		},
		unsynced: {
			on: {
				dispose: toDisposed,
				fail: ({ context, event }) =>
					event.run === context.run
						? {
								context: {
									error: event.error,
									rejection: event.permanent ? event.error : undefined,
								},
								target: 'failed',
							}
						: undefined,
				outside: outcome('outsideTcf'),
				save: startSave,
				sync: restartSync,
				synced: outcome('ready'),
			},
		},
	},
});

type CmpApiEvent =
	| { type: 'install'; api: CMPApi; key: string; applies: boolean }
	| { type: 'destroy' };

const install = ({
	event,
}: {
	event: Extract<CmpApiEvent, { type: 'install' }>;
}): {
	context: { api: CMPApi; key: string };
	target: 'insideTcf' | 'outsideTcf';
} => ({
	context: { api: event.api, key: event.key },
	target: event.applies ? 'insideTcf' : 'outsideTcf',
});

const toDestroyed = {
	context: { api: null, key: '' },
	target: 'destroyed',
} as const;

/**
 * What answers `__tcfapi` for one handle: the stub until the first sync,
 * then a CMP API for a policy outside or inside TCF, configured by `key`
 * (CMP ID, version, publisher country and whether TCF applies). A new key
 * installs a new API, which takes over the old one's event listeners; the
 * old one is destroyed as its state ends.
 */
const cmpApiMachine = createFSM<
	{ api: CMPApi | null; key: string },
	CmpApiEvent,
	Record<'destroyed' | 'insideTcf' | 'outsideTcf' | 'stub', unknown>
>({
	context: { api: null, key: '' },
	initial: 'stub',
	states: {
		destroyed: {},
		insideTcf: { on: { destroy: toDestroyed, install } },
		outsideTcf: { on: { destroy: toDestroyed, install } },
		stub: { on: { destroy: toDestroyed, install } },
	},
});

/**
 * Creates a TCF store, `__tcfapi` implementation, and vendor check on a
 * contract-2 consent session.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Cohesive lifecycle for session TCF store, __tcfapi, and vendor check.
export const createSessionIAB = function createSessionIAB(
	options: CreateSessionIABOptions
): IABHandle {
	const declaredCustomVendors = distinctCustomVendors(options.customVendors);
	/** The declared custom vendors, less any whose id a listed vendor uses. */
	let customVendors = declaredCustomVendors;
	const listeners = new Set<() => void>();

	let session: ConsentSession | null = options.session ?? null;
	/** The display status last given to the installed CMP API. */
	let displayStatus: DisplayStatus | null = null;
	/** The vendor list the installed CMP API serves. */
	let cmpGvl: GlobalVendorList | null = null;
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
	let activeConsentMaxDays: number | undefined;

	let baseGvl: GlobalVendorList | null = options.gvl ?? null;
	let narrowedGvl: GlobalVendorList | null = null;
	/** The last narrowing of `baseGvl`, so an unchanged allowlist keeps the same list. */
	let narrowing: {
		base: GlobalVendorList;
		vendors: string;
		gvl: GlobalVendorList;
	} | null = null;
	let adTechProviders: AdTechProvider[] | undefined;
	/** The provider configuration whose list was asked for; `null` before any. */
	let providersKey: string | null = null;
	/** Settles once that list landed or failed. Never rejects. */
	let providersLoad: Promise<void> = Promise.resolve();
	let providersSettled = true;
	let confirmed: ConfirmedTcfSignals | null = null;
	let confirmedTcString = '';
	let confirmedAddtlConsent: string | undefined;
	let pendingBlanket: 'accept' | 'reject' | null = null;
	/** Bumped by every selection the visitor makes through the handle. */
	let selectionRevision = 0;
	let lastSyncKey = '';
	let unregisterVendorCheck: (() => void) | null = null;
	let unregisterReader: (() => void) | null = null;
	let unsubscribeSession: (() => void) | null = null;
	let unsubscribeKernelSession: (() => void) | null = null;
	let unsubscribeKernel: (() => void) | null = null;

	/**
	 * Why the last sync could not finish setting up, such as a CMP API that
	 * failed to install. `whenReady()` reports it, and a later call retries.
	 */
	let installError: unknown;
	/** Whether a `whenReady()` caller has been told of `installError`. */
	let installErrorReported = false;
	/** Callers waiting for the running sync to settle. */
	const waiters = new Set<{
		resolve: () => void;
		reject: (error: unknown) => void;
	}>();

	/** Settles every wait with what the machine reached. */
	const settleWaiters = (
		snapshot: FSMSnapshot<ReadinessContext, ReadinessState>
	): void => {
		const { context, value } = snapshot;
		const failure =
			context.rejection ?? (value === 'failed' ? context.error : undefined);
		const settling = [...waiters];
		waiters.clear();
		for (const waiter of settling) {
			if (failure === undefined) {
				waiter.resolve();
			} else {
				waiter.reject(failure);
			}
		}
	};

	let store: KernelIABState = {
		adTechProviderConsents: {},
		adTechProviders: undefined,
		authority: null,
		cmpId: activeCmpId || null,
		consentMaxDays: undefined,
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
	/** Destroys the API a state installed when the state ends. */
	const enterInstalled = (
		{ context }: { context: { api: CMPApi | null } },
		scope: StateScope
	): void => {
		// A new API has been told no display status yet.
		displayStatus = null;
		scope.onExit(() => {
			try {
				context.api?.destroy();
			} catch {
				// swallow teardown errors
			}
		});
	};

	const cmpPhase = runFSM(cmpApiMachine, {
		insideTcf: enterInstalled,
		outsideTcf: enterInstalled,
	});

	const installedCmpApi = (): CMPApi | null =>
		cmpPhase.getSnapshot().context.api;

	const publishDisplayStatus = (): void => {
		const cmpApi = installedCmpApi();
		if (!cmpApi) {
			return;
		}
		const next = currentDisplayStatus();
		if (displayStatus === next) {
			return;
		}
		displayStatus = next;
		cmpApi.setDisplayStatus(next);
	};

	/**
	 * Installs the CMP API for the current configuration, or gives the
	 * installed one a new vendor list. Callers publish the confirmed TC data
	 * with `updateConsent` afterwards.
	 */
	const ensureCmpApi = (applies: boolean, gvl: GlobalVendorList): void => {
		if (cmpPhase.matches('destroyed')) {
			return;
		}
		const key = `${activeCmpId}|${activeCmpVersion}|${activePublisherCountryCode}|${applies ? '1' : '0'}`;
		const installed = cmpPhase.getSnapshot().context;
		if (installed.api && installed.key === key) {
			if (cmpGvl !== gvl) {
				cmpGvl = gvl;
				installed.api.updateVendorList(gvl);
			}
			return;
		}
		const config: CMPApiConfig & { publisherCountryCode?: string } = {
			cmpId: applies ? activeCmpId : activeCmpId || 0,
			cmpVersion: activeCmpVersion,
			gdprApplies: applies,
			getAddtlConsent: (tc) =>
				tc && tc === confirmedTcString ? confirmedAddtlConsent : undefined,
			getMaxAgeDays: () => consentMaxDaysFromPolicy(session?.policy),
			gvl,
			publisherCountryCode: activePublisherCountryCode,
		};
		// Created before the old one goes, so it takes over its listeners.
		const api = createCMPApi(config);
		cmpGvl = gvl;
		cmpPhase.send({ api, applies, key, type: 'install' });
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
		if (!activeVendors?.length) {
			return baseGvl;
		}
		const vendors = activeVendors.join(',');
		if (narrowing?.base !== baseGvl || narrowing.vendors !== vendors) {
			narrowing = {
				base: baseGvl,
				gvl: narrowGVLToVendors(baseGvl, activeVendors),
				vendors,
			};
		}
		return narrowing.gvl;
	};

	const providerConfigKey = (): string => {
		const config = activeAdditionalConsent;
		return config?.providers.length
			? `${config.url ?? ''}|${config.providers.join(',')}`
			: '';
	};

	/** Whether the configured provider list is still to land. */
	const providersPending = (): boolean => {
		const key = providerConfigKey();
		return key !== '' && !(providersKey === key && providersSettled);
	};

	/**
	 * Asks for the configured provider list, once per configuration. A
	 * failure leaves the TC string working, since the AC string only
	 * supplements it: Additional Consent is then off for this page load.
	 */
	const loadProvidersOnce = (): Promise<void> => {
		const key = providerConfigKey();
		if (key === providersKey) {
			return providersLoad;
		}
		const config = activeAdditionalConsent;
		providersKey = key;
		adTechProviders = undefined;
		providersSettled = key === '';
		providersLoad =
			key === ''
				? Promise.resolve()
				: (async () => {
						let list: AdTechProvider[] | undefined;
						try {
							list = await fetchAdTechProviders(
								config?.providers ?? [],
								config?.url
							);
						} catch (error) {
							// oxlint-disable-next-line no-console -- A site owner needs to see why Additional Consent is missing.
							console.warn(
								'[inth] Additional Consent is off: the ad tech provider list did not load.',
								error
							);
						}
						if (providersKey === key) {
							adTechProviders = list;
							providersSettled = true;
						}
					})();
		return providersLoad;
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
			askAgain: false,
			cmpId: activeCmpId,
			consentMaxDays: activeConsentMaxDays,
			enabled: true,
			gvl,
			publisherRestrictions: activeRestrictions,
			tcString: '',
		});
		updateVendorCheck();
		ensureCmpApi(true, gvl);
		publishDisplayStatus();
		if (hadConfirmed) {
			installedCmpApi()?.updateConsent('', undefined, true);
		}
	};

	const restoreStoredRecord = async (
		current: ConsentSession,
		gvl: GlobalVendorList,
		stored: { output: string; nativeInput: string | null },
		sig: string,
		scope: StateScope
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
			if (!scope.active) {
				return;
			}
			// A material change to what the visitor agreed to: the stored
			// string was confirmed under other restrictions.
			const restrictionsChanged = !sameListedRestrictions(
				narrowed.consentData.publisherRestrictions ?? [],
				activeRestrictions,
				gvl.vendors
			);
			if (
				narrowed.lapsed ||
				narrowed.policyVersionChanged ||
				restrictionsChanged
			) {
				// The confirmation no longer stands, so none of it is published:
				// vendor consents, legitimate interest and special features go
				// with the purposes.
				lastSyncKey = sig;
				resetToUnconfirmed(gvl);
				// A lapse reopens the session's own prompt. A changed restriction
				// or TCF policy version does not, so the UI is told to ask.
				if (narrowed.policyVersionChanged || restrictionsChanged) {
					patchStore({ askAgain: true });
				}
				return;
			}
			// A provider Google removed from its list is no longer consented.
			// Until the list lands the stored AC string is held back: it is
			// published once it has been checked against the list.
			const nextAddtl = providersPending()
				? undefined
				: pruneAdditionalConsent(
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
				askAgain: false,
				cmpId: activeCmpId,
				consentMaxDays: activeConsentMaxDays,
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
			installedCmpApi()?.updateConsent(narrowed.tcString, undefined, true);
		} catch {
			if (scope.active) {
				lastSyncKey = sig;
				resetToUnconfirmed(gvl);
			}
		}
	};

	/**
	 * Publishes the provider list once it landed. The visitor's draft is left
	 * alone: they may have chosen while the list was loading. A restored
	 * record gets its AC string now, checked against the list.
	 */
	const applyLandedProviders = (
		stored: { nativeInput: string | null } | undefined
	): void => {
		if (store.adTechProviders === adTechProviders) {
			return;
		}
		if (!confirmedTcString || !confirmed) {
			patchStore({ adTechProviders });
			return;
		}
		const nextAddtl = pruneAdditionalConsent(
			narrowAdditionalConsent(
				stored?.nativeInput ?? undefined,
				confirmed.purposeConsents
			),
			adTechProviders
		);
		const consented = nextAddtl
			? (decodeAdditionalConsent(nextAddtl)?.consented ?? [])
			: [];
		confirmedAddtlConsent = nextAddtl;
		patchStore({
			adTechProviderConsents: Object.fromEntries(
				(adTechProviders ?? []).map(({ id }) => [
					String(id),
					consented.includes(id),
				])
			),
			adTechProviders,
		});
		installedCmpApi()?.updateConsent(confirmedTcString, undefined, true);
	};

	const applyOutsideTcf = (sig: string): void => {
		lastSyncKey = sig;
		confirmed = null;
		confirmedTcString = '';
		confirmedAddtlConsent = undefined;
		activeConsentMaxDays = undefined;
		unregisterVendorCheck?.();
		unregisterVendorCheck = null;
		patchStore({
			cmpId: activeCmpId || null,
			consentMaxDays: undefined,
			enabled: false,
			gvl: null,
			tcString: null,
		});
		ensureCmpApi(false, OUTSIDE_TCF_GVL);
		installedCmpApi()?.updateConsent('', undefined, false);
	};

	/** The vendor list with the restrictions checked against it. */
	const loadSyncAssets = async (
		scope: StateScope
	): Promise<GlobalVendorList | null> => {
		const gvl = await loadVendorList();
		if (!scope.active || !gvl) {
			return null;
		}
		activeRestrictions = validatePublisherRestrictions(activeRestrictions, {
			gvl,
		});
		return gvl;
	};

	const syncSignature = (
		current: ConsentSession,
		adapter: PolicyTcfAdapterOptions | null
	): string => {
		const stored = current.adapterRecords['iab-tcf'];
		const missingStanding =
			!stored?.output && hasStandingNonNecessaryConsent(current) ? '1' : '0';
		const consentMax = current.policy?.settings.consentMax?.join(',') ?? '';
		return `${adapter ? JSON.stringify(adapter) : 'none'}|${stored?.output ?? ''}|${stored?.nativeInput ?? ''}|${missingStanding}|${consentMax}|${gatesSignature(current)}`;
	};

	/** Drops the declared custom vendors whose id a listed vendor uses. */
	const relistCustomVendors = (gvl: GlobalVendorList): void => {
		const listed = withoutRegisteredIds(declaredCustomVendors, gvl);
		if (
			listed.length !== customVendors.length ||
			listed.some((vendor, index) => vendor !== customVendors[index])
		) {
			customVendors = listed;
			patchStore({ customVendors });
		}
	};

	/**
	 * Publishes the vendor list and the visitor's stored or blank state, then
	 * waits for the provider list. The vendor list goes out first: a slow or
	 * failing provider list must not hold back the banner, the vendor list or
	 * the TC string.
	 */
	const publishForSession = async (
		current: ConsentSession,
		gvl: GlobalVendorList,
		stored: ConsentSession['adapterRecords']['iab-tcf'],
		sig: string,
		scope: StateScope
	): Promise<void> => {
		const providers = loadProvidersOnce();
		if (sig !== lastSyncKey) {
			if (stored?.output) {
				await restoreStoredRecord(current, gvl, stored, sig, scope);
			} else {
				lastSyncKey = sig;
				resetToUnconfirmed(gvl);
				if (hasStandingNonNecessaryConsent(current)) {
					patchStore({ askAgain: true });
				}
			}
			// This run set everything up, the CMP API included.
			installError = undefined;
			if (!scope.active) {
				return;
			}
		}
		await providers;
		if (scope.active) {
			applyLandedProviders(stored);
		}
	};

	/**
	 * One sync of the handle with `current`, run by the state that owns it.
	 * It tells the machine how it ended; a run the machine has left drops
	 * its results. `settled` is whether an earlier sync finished: an
	 * unchanged session then only republishes the display status.
	 */
	const runSync = async (
		current: ConsentSession,
		run: number,
		settled: boolean,
		scope: StateScope
	): Promise<void> => {
		// oxlint-disable-next-line no-use-before-define -- Runs from the machine's handlers, after the runner exists.
		const { send } = readiness;
		const adapter = findTcfAdapter(current.adapters);
		const stored = current.adapterRecords['iab-tcf'];
		const sig = syncSignature(current, adapter);
		if (settled && sig === lastSyncKey) {
			const nextMaxDays = consentMaxDaysFromPolicy(current.policy);
			if (nextMaxDays !== activeConsentMaxDays) {
				activeConsentMaxDays = nextMaxDays;
				patchStore({ consentMaxDays: activeConsentMaxDays });
			}
			publishDisplayStatus();
			send({ run, type: tcfAdapter ? 'synced' : 'outside' });
			return;
		}

		tcfAdapter = adapter;
		if (!adapter) {
			applyOutsideTcf(sig);
			send({ run, type: 'outside' });
			return;
		}

		applyAdapterConfig(adapter);
		activeConsentMaxDays = consentMaxDaysFromPolicy(current.policy);
		let gvl: GlobalVendorList | null;
		try {
			gvl = await loadSyncAssets(scope);
		} catch (error) {
			// An unsupported restriction fails the same way every time; a
			// vendor list that did not load may load on a later try.
			send({
				error,
				permanent: error instanceof PublisherRestrictionError,
				run,
				type: 'fail',
			});
			return;
		}
		if (!scope.active) {
			return;
		}
		if (!gvl) {
			patchStore({ enabled: false, gvl: null });
			send({ run, type: 'outside' });
			return;
		}

		narrowedGvl = gvl;
		relistCustomVendors(gvl);
		try {
			await publishForSession(current, gvl, stored, sig, scope);
		} catch (error) {
			// Setting up can throw, for one when a call a page queued on the
			// stub throws as the CMP API replays it. Readiness reports it
			// instead of leaving a rejection nobody hears.
			// The error stands even when a newer run has started: setting up
			// notifies the session, which starts one, and that run finds the
			// state already published and does not set up again.
			// oxlint-disable-next-line no-use-before-define -- As above.
			if (!readiness.matches('disposed')) {
				installError = error;
			}
		}
		send({ run, type: 'synced' });
	};

	const readiness = runFSM(readinessMachine, {
		disposed: settleWaiters,
		failed: settleWaiters,
		outsideTcf: settleWaiters,
		ready: settleWaiters,
		saving: settleWaiters,
		syncing: ({ context }, scope) => {
			if (context.session) {
				void runSync(context.session, context.run, true, scope);
			}
		},
		unsynced: ({ context }, scope) => {
			if (context.session) {
				void runSync(context.session, context.run, false, scope);
			}
		},
	});

	const isDisposed = (): boolean => readiness.matches('disposed');

	const scheduleSync = (current: ConsentSession): void => {
		if (current.status !== 'pending') {
			readiness.send({ session: current, type: 'sync' });
		}
	};

	/**
	 * Waits until the running sync settles. A sync that failed in a way
	 * that may pass, such as a vendor list that did not load, is tried
	 * again; a deterministic failure rejects at once.
	 */
	const whenSettled = (): Promise<void> => {
		if (
			session &&
			readiness.matches('failed') &&
			readiness.getSnapshot().context.rejection === undefined
		) {
			scheduleSync(session);
		}
		const { context, value } = readiness.getSnapshot();
		if (context.rejection !== undefined) {
			return Promise.reject(context.rejection);
		}
		if (value === 'failed') {
			return Promise.reject(context.error);
		}
		if (value !== 'unsynced' && value !== 'syncing') {
			return Promise.resolve();
		}
		return new Promise((resolve, reject) => {
			waiters.add({ reject, resolve });
		});
	};

	const attachSession = (attached: ConsentSession): void => {
		if (isDisposed() || (session === attached && unsubscribeSession !== null)) {
			return;
		}
		// A kernel that starts another session replaces this one: what was
		// registered on the old one goes with it.
		unregisterReader?.();
		unsubscribeSession?.();
		unregisterVendorCheck?.();
		unregisterVendorCheck = null;
		session = attached;
		unregisterReader = registerSessionTCFReader(attached, {
			getTcString: () => confirmedTcString,
			isReady: () =>
				!readiness.matches('unsynced') &&
				Boolean(narrowedGvl && confirmedTcString),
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
		void wakeKernelSession(options.kernel);
	}

	if (options.kernel) {
		unsubscribeKernel = options.kernel.subscribe(() => {
			if (tcfAdapter) {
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
			publisherCountryCode: activePublisherCountryCode,
		});
	};

	/**
	 * `actionAt` is given only for a save that waited for the provider list:
	 * the act then carries the click's time, as an early tap does. Any other
	 * save is committed at once and the session stamps it on its own clock.
	 */
	const commitSessionAction = (
		current: ConsentSession,
		blanket: 'accept' | 'reject' | null,
		customDraft: Map<string, boolean>,
		record: V3AdapterRecord,
		actionAt: number | undefined,
		by: SaveClick['by'] = {}
	) => {
		const when: SaveClick['by'] & { actionAt?: number } = { ...by };
		if (actionAt !== undefined) {
			when.actionAt = actionAt;
		}
		const controls = current.envelope?.controls ?? [];
		if (blanket === 'accept' && controls.some((c) => c.kind === 'accept-all')) {
			return current.press('accept-all', {
				adapters: [record],
				source: 'banner',
				...when,
			});
		}
		if (blanket === 'reject' && controls.some((c) => c.kind === 'reject-all')) {
			return current.press('reject-all', {
				adapters: [record],
				source: 'banner',
				...when,
			});
		}
		return current.save({
			adapters: [record],
			draft: customDraft,
			source: 'dialog',
			...when,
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

	/** A selection made one by one: it ends a blanket choice. */
	const touch = (): void => {
		pendingBlanket = null;
		selectionRevision += 1;
	};

	const sessionResets = (): number | undefined => session?.capture()?.resets;

	const captureClick = (context?: IABSaveContext): SaveClick => {
		const awaitingProviders =
			readiness.matches('unsynced') &&
			Boolean(
				(activeAdditionalConsent ?? options.additionalConsent)?.providers.length
			);
		return {
			at: Date.now(),
			awaitingProviders,
			by: attributionOf(context),
			resets: sessionResets(),
			revision: selectionRevision,
			shownProviders: awaitingProviders
				? new Set((adTechProviders ?? []).map(({ id }) => String(id)))
				: null,
		};
	};

	/** Whether consent was cleared, in this tab or another, since the click. */
	const clearedSince = (click: SaveClick): boolean =>
		click.resets !== undefined && sessionResets() !== click.resets;

	/**
	 * Whether a save still stands for what the visitor confirmed at the click.
	 * A cleared session, or a selection changed while the provider list
	 * loaded, is an error the caller hears. A selection changed at any other
	 * time was superseded, and a newer save carries it: this one ends quietly.
	 */
	const stillConfirmed = (click: SaveClick): boolean => {
		if (clearedSince(click)) {
			throw new Error(CLEARED_MESSAGE);
		}
		if (selectionRevision === click.revision) {
			return true;
		}
		if (click.awaitingProviders) {
			throw new Error(SELECTIONS_CHANGED_MESSAGE);
		}
		return false;
	};

	/**
	 * The AC string for a save. Providers that landed while the save waited
	 * were never shown, so the visitor chooses for them on a later save.
	 */
	const additionalConsentAt = (
		click: SaveClick,
		purposeConsents: Readonly<Record<number, boolean>>
	): string | undefined => {
		const { shownProviders } = click;
		const listed = (adTechProviders ?? []).filter(
			({ id }) => shownProviders === null || shownProviders.has(String(id))
		);
		if (listed.length === 0) {
			return undefined;
		}
		// Every listed provider is disclosed; the visitor's switches say
		// which are consented.
		const consents = store.adTechProviderConsents ?? {};
		return additionalConsentFor(
			Object.fromEntries(
				listed.map(({ id }) => [String(id), consents[String(id)] === true])
			),
			purposeConsents
		);
	};

	/**
	 * Commits the save. On a refusal or an error the vendor check goes back
	 * to what was confirmed before, and the caller hears why.
	 */
	const commitOrRestore = async (
		current: ConsentSession,
		blanket: 'accept' | 'reject' | null,
		customDraft: Map<string, boolean>,
		record: V3AdapterRecord,
		click: SaveClick,
		previousConfirmed: ConfirmedTcfSignals | null
	): Promise<void> => {
		const restore = (): void => {
			confirmed = previousConfirmed;
			updateVendorCheck();
		};
		let ok = false;
		try {
			({ ok } = await commitSessionAction(
				current,
				blanket,
				customDraft,
				record,
				click.awaitingProviders ? click.at : undefined,
				click.by
			));
		} catch (error) {
			restore();
			throw error;
		}
		if (!ok) {
			restore();
			throw new Error('Unable to save IAB preferences.');
		}
	};

	/**
	 * Waits until the module is set up. A failed setup is reported to the
	 * first caller. A call after that retries it, and concurrent callers
	 * share the attempt.
	 */
	const awaitSetup = async (): Promise<void> => {
		if (
			installError !== undefined &&
			installErrorReported &&
			!isDisposed() &&
			session
		) {
			installError = undefined;
			installErrorReported = false;
			lastSyncKey = '';
			scheduleSync(session);
		}
		await whenSettled();
		if (installError !== undefined) {
			installErrorReported = true;
			throw new Error(
				`Unable to load IAB privacy settings: ${installError instanceof Error ? installError.message : 'the consent API could not be set up'}`,
				{ cause: installError }
			);
		}
	};

	let unregisterControls: (() => void) | undefined;

	const handle: IABHandle = {
		acceptAll() {
			if (!narrowedGvl) {
				return;
			}
			pendingBlanket = 'accept';
			selectionRevision += 1;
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
			return installedCmpApi();
		},
		dispose() {
			readiness.send({ type: 'dispose' });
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
			cmpPhase.send({ type: 'destroy' });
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
			selectionRevision += 1;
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
		async save(context?: IABSaveContext) {
			// The visitor confirmed now. The time, the selections and the
			// providers listed are the click's, not those at the end of a wait.
			const click = captureClick(context);
			await whenSettled();
			if (isDisposed() || !session || !narrowedGvl || !tcfAdapter) {
				return;
			}
			if (!stillConfirmed(click)) {
				return;
			}
			const blanket = pendingBlanket;
			pendingBlanket = null;
			const actionAt = click.at;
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
				publisherCountryCode: activePublisherCountryCode,
			};
			const tcString = await generateTCString(
				saveConsentData,
				narrowedGvl,
				tcConfig
			);
			const addtlConsent = additionalConsentAt(
				click,
				saveConsentData.purposeConsents
			);
			// Encoding is asynchronous: a clear or a new selection can land in it.
			if (isDisposed() || !stillConfirmed(click)) {
				return;
			}
			const record: V3AdapterRecord = {
				kind: 'iab-tcf',
				nativeInput: addtlConsent ?? null,
				output: tcString,
				version: '1',
			};

			// Saving holds back syncs, and drops the one in flight.
			readiness.send({ type: 'save' });
			const previousConfirmed = confirmed;
			try {
				// Publish the candidate confirmed signals before committing so
				// session subscribers (such as the script loader) evaluate the
				// updated vendor check when gates change during the commit.
				confirmed = toConfirmedSignals(saveConsentData);
				updateVendorCheck();
				await commitOrRestore(
					session,
					blanket,
					customDraft,
					record,
					click,
					previousConfirmed
				);
				if (isDisposed()) {
					return;
				}
				// Cleared while the commit was in flight: the session dropped
				// what was sent before the clear, so nothing of it is published.
				if (clearedSince(click)) {
					resetToUnconfirmed(narrowedGvl);
					throw new Error(CLEARED_MESSAGE);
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
				if (isDisposed()) {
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
					askAgain: false,
					purposeConsents: { ...postNarrowed.consentData.purposeConsents },
					purposeLegitimateInterests: {
						...postNarrowed.consentData.purposeLegitimateInterests,
					},
					tcString: finalTcString,
				});
				updateVendorCheck();
				lastSyncKey = syncSignature(session, tcfAdapter);
				ensureCmpApi(true, narrowedGvl);
				// The save installs the CMP API when an earlier setup failed.
				installError = undefined;
				publishDisplayStatus();
				installedCmpApi()?.updateConsent(
					finalTcString,
					postNarrowed.consentData,
					true
				);
			} finally {
				// The last save runs a sync asked for meanwhile.
				readiness.send({ type: 'saved' });
			}
		},
		setAdTechProviderConsent(id, value) {
			touch();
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
			touch();
			patchStore({
				purposeConsents: { ...store.purposeConsents, [id]: value },
			});
		},
		setPurposeLegitimateInterest(id, value) {
			if (value && CONSENT_ONLY_PURPOSES.includes(id)) {
				return;
			}
			touch();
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
			touch();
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
			touch();
			patchStore({
				specialFeatureOptIns: { ...store.specialFeatureOptIns, [id]: value },
			});
		},
		setVendorConsent(id, value) {
			touch();
			patchStore({
				vendorConsents: { ...store.vendorConsents, [String(id)]: value },
			});
		},
		setVendorLegitimateInterest(id, value) {
			touch();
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
		whenReady: () => awaitSetup(),
	};

	if (options.kernel) {
		const controls: KernelIABControls & {
			getState: () => Readonly<KernelIABState>;
			subscribe: (listener: () => void) => () => void;
		} = {
			acceptAll: () => handle.acceptAll(),
			getState: () => ({ ...store }),
			rejectAll: () => handle.rejectAll(),
			save: (context) => handle.save(context),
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
