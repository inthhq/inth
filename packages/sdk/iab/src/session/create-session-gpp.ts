/**
 * Output-only IAB GPP (`__gpp`) driver for a contract-2 policy-packs consent
 * session. Reads the resolved policy's `iab-gpp` adapter, rights, notices,
 * `allows()`, GPC signals, and (when `iab-tcf` also applies) the TC string —
 * never the contract-1 kernel rules.
 */

import type { ConsentKernel } from '@inth/sdk-core';
import { onKernelSession } from '@inth/sdk-core/iab-support';
import type { ConsentSession } from '@inth/sdk-core/session';

import type { GPPHandle, GPPRuntimeDependencies } from '../gpp/create-gpp';
import { createGPPCmpApi } from '../gpp/create-gpp-cmp-api';
import type { GPPSectionState, GPPState } from '../gpp/create-gpp-cmp-api';
import type { GPPPingData } from '../gpp/gpp-api.model';
import { encodeUSSection } from '../gpp/gpp-encoder.model';
import type { USSectionValues } from '../gpp/gpp-encoder.model';
import {
	GPC_SUBSECTION_TYPE,
	TCF_EU_PREFIX,
	TCF_EU_SECTION_ID,
	US_NATIONAL_SECTION,
	US_SECTIONS,
	US_STATE_SECTIONS,
} from '../gpp/gpp-sections.model';
import type { USSectionDefinition } from '../gpp/gpp-sections.model';
import { destroyGPPStub, initializeGPPStub } from '../gpp/initialize-gpp-stub';
import { parseTCFEUSection } from '../gpp/parse-tcf-eu-section';
import type {
	GPPMspaMode,
	GPPUSApproach,
	GPPUSFallback,
} from '../gpp/us-section.model';
import { isValidCmpId, MAX_CMP_ID } from '../tcf/cmp-id.model';
import { getSessionTCFReader } from './session-tcf-registry';
import { findTcfAdapter, hasGppAdapter } from './tcf-adapter-options.model';

const UNREGISTERED_CMP_ID = 1;

const yesNo = (value: boolean): number => (value ? 1 : 2);

const assertGPPCmpId = function assertGPPCmpId(value: number): number {
	if (value !== UNREGISTERED_CMP_ID && !isValidCmpId(value)) {
		throw new Error(
			`@inth/sdk/iab/gpp: cmpId must be 1 (no registered CMP ID) or a registered CMP ID up to ${MAX_CMP_ID}. Received: ${String(value)}.`
		);
	}
	return value;
};

/** Options for {@link createSessionGPP}. */
export interface CreateSessionGPPOptions {
	session?: ConsentSession;
	kernel?: ConsentKernel;
	cmpId?: number;
	usApproach?: GPPUSApproach;
	usFallback?: GPPUSFallback;
	mspaMode?: GPPMspaMode;
	tcf?: boolean;
}

const parseTerritory = function parseTerritory(
	territory: string | null | undefined
): { country: string | null; region: string | null } {
	if (!territory) {
		return { country: null, region: null };
	}
	const upper = territory.toUpperCase();
	const dash = upper.indexOf('-');
	if (dash === -1) {
		return { country: upper, region: null };
	}
	return {
		country: upper.slice(0, dash),
		region: upper.slice(dash + 1),
	};
};

const resolveSessionUSSection = function resolveSessionUSSection(
	session: ConsentSession,
	approach: GPPUSApproach,
	fallback: GPPUSFallback
): USSectionDefinition | null {
	const { country, region } = parseTerritory(
		session.view?.resolution.place.territory
	);
	if (country !== 'US') {
		return null;
	}
	if (approach === 'national') {
		return US_NATIONAL_SECTION;
	}
	const state = region ? US_STATE_SECTIONS[region] : undefined;
	if (state) {
		return state;
	}
	return fallback === 'usnat' ? US_NATIONAL_SECTION : null;
};

const isSessionGpcActive = function isSessionGpcActive(
	session: ConsentSession,
	kernel: ConsentKernel | undefined
): boolean {
	if (kernel?.getSnapshot().signals?.gpc === true) {
		return true;
	}
	const gateSignals = session.gateInput?.input.state.signals ?? [];
	if (gateSignals.some((s) => s.signal === 'gpc' && s.liftedAt === undefined)) {
		return true;
	}
	return session.state.signals.some(
		(s) => s.signal === 'gpc' && s.liftedAt === undefined
	);
};

const resolveSessionUSSectionValues = function resolveSessionUSSectionValues(
	definition: USSectionDefinition,
	session: ConsentSession,
	kernel: ConsentKernel | undefined,
	mspaMode: GPPMspaMode | undefined
): USSectionValues {
	const { policy } = session;
	const hasRight = (
		activity: 'sale' | 'share' | 'targeted-ads' | 'sensitive-use'
	) => policy?.rights.some((r) => r.activities.includes(activity)) === true;
	const hasNotice =
		policy?.duties.noticeAtCollection === true ||
		(policy?.notices.length ?? 0) > 0;
	const covered = mspaMode !== undefined;
	const serviceProvider = mspaMode === 'service-provider';
	const sensitiveNotice = hasRight('sensitive-use') ? 1 : 0;

	const scalarValues: Record<string, number> = {
		MspaCoveredTransaction: yesNo(covered),
		MspaOptOutOptionMode: covered ? yesNo(mspaMode === 'opt-out-option') : 0,
		MspaServiceProviderMode: covered ? yesNo(serviceProvider) : 0,
		ProcessingNotice: yesNo(hasNotice),
		SaleOptOut: serviceProvider ? 0 : yesNo(!session.allows('sale')),
		SaleOptOutNotice: serviceProvider ? 0 : yesNo(hasRight('sale')),
		SensitiveDataLimitUseNotice: sensitiveNotice,
		SensitiveDataLimitUseOptOut: hasRight('sensitive-use')
			? yesNo(!session.allows('sensitive-use'))
			: 0,
		SensitiveDataOptOutNotice: sensitiveNotice,
		SensitiveDataProcessingOptOutNotice: sensitiveNotice,
		SharingNotice: yesNo(hasNotice),
		SharingOptOut: serviceProvider ? 0 : yesNo(!session.allows('share')),
		SharingOptOutNotice: serviceProvider ? 0 : yesNo(hasRight('share')),
		TargetedAdvertisingOptOut: serviceProvider
			? 0
			: yesNo(!session.allows('targeted-ads')),
		TargetedAdvertisingOptOutNotice: serviceProvider
			? 0
			: yesNo(hasRight('targeted-ads')),
		Version: definition.version,
	};

	const core: USSectionValues['core'] = {};
	for (const [name, , count] of definition.core) {
		core[name] =
			count === undefined
				? (scalarValues[name] ?? 0)
				: Array.from({ length: count }, () => 0);
	}
	return { core, gpc: isSessionGpcActive(session, kernel) };
};

/**
 * Mounts `__gpp` on a contract-2 consent session.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Cohesive GPP lifecycle over a contract-2 session.
export const createSessionGPP = function createSessionGPP(
	options: CreateSessionGPPOptions,
	dependencies: GPPRuntimeDependencies = { parseTCFEUSection }
): GPPHandle {
	const {
		kernel,
		mspaMode,
		tcf = true,
		usApproach = 'state',
		usFallback = 'usnat',
	} = options;
	const configuredCmpId =
		options.cmpId === undefined ? undefined : assertGPPCmpId(options.cmpId);
	const usSections = US_SECTIONS.filter((section) =>
		section === US_NATIONAL_SECTION
			? usApproach === 'national' || usFallback === 'usnat'
			: usApproach === 'state'
	);
	const supportedAPIs = [
		...(tcf ? [`${TCF_EU_SECTION_ID}:${TCF_EU_PREFIX}`] : []),
		...usSections.map((section) => `${section.id}:${section.prefix}`),
	];

	let session: ConsentSession | null = options.session ?? null;
	let disposed = false;
	let decoded: { tcString: string; parsed: GPPSectionState['parsed'] } | null =
		null;
	const decoding = new Set<string>();
	let unsubscribeSession: (() => void) | null = null;
	let unsubscribeKernelSession: (() => void) | null = null;
	let unsubscribeKernel: (() => void) | null = null;
	let unsubscribeTcf: (() => void) | null = null;
	let boundTcfReader: ReturnType<typeof getSessionTCFReader> = null;

	const currentTCString = (current: ConsentSession): string => {
		const reader = getSessionTCFReader(current);
		if (reader) {
			return reader.getTcString();
		}
		return current.adapterRecords['iab-tcf']?.output ?? '';
	};

	const isVisible = (current: ConsentSession | null): boolean => {
		if (kernel) {
			const ui = kernel.getSnapshot().activeUI;
			return ui === 'banner' || ui === 'dialog';
		}
		if (!current || current.status !== 'ready') {
			return false;
		}
		return (
			current.firstLayer !== 'none' &&
			current.dismissed?.policy !== current.view?.hashes.policy
		);
	};

	const resolveCmpId = (current: ConsentSession | null): number => {
		if (configuredCmpId !== undefined) {
			return configuredCmpId;
		}
		const fromAdapter = findTcfAdapter(current?.adapters)?.cmpId;
		return isValidCmpId(fromAdapter) ? fromAdapter : UNREGISTERED_CMP_ID;
	};

	if (typeof window !== 'undefined' && typeof document !== 'undefined') {
		initializeGPPStub();
	}

	let published: GPPState = {
		applicableSections: [0],
		cmpDisplayStatus: isVisible(session) ? 'visible' : 'hidden',
		cmpId: resolveCmpId(session),
		sections: [],
		signalStatus: 'not ready',
	};
	const api = createGPPCmpApi({ initial: published, supportedAPIs });

	const decodeTCString = async (
		tcString: string,
		onDecoded: () => void
	): Promise<void> => {
		if (decoding.has(tcString)) {
			return;
		}
		decoding.add(tcString);
		let parsed: GPPSectionState['parsed'] = null;
		try {
			parsed = await dependencies.parseTCFEUSection(tcString);
		} catch {
			// Publish raw TC string without parsed form on decode error.
		}
		decoding.delete(tcString);
		if (disposed || !session || currentTCString(session) !== tcString) {
			return;
		}
		decoded = { parsed, tcString };
		onDecoded();
	};

	const resolveSections = (
		current: ConsentSession,
		onDecoded: () => void
	): Pick<GPPState, 'applicableSections' | 'sections'> | null => {
		if (!hasGppAdapter(current.adapters)) {
			return { applicableSections: [-1], sections: [] };
		}
		if (tcf && findTcfAdapter(current.adapters) !== null) {
			const tcString = currentTCString(current);
			if (!tcString) {
				return { applicableSections: [TCF_EU_SECTION_ID], sections: [] };
			}
			if (decoded?.tcString !== tcString) {
				void decodeTCString(tcString, onDecoded);
				return null;
			}
			return {
				applicableSections: [TCF_EU_SECTION_ID],
				sections: [
					{
						encoded: tcString,
						id: TCF_EU_SECTION_ID,
						parsed: decoded.parsed,
						prefix: TCF_EU_PREFIX,
					},
				],
			};
		}
		const definition = resolveSessionUSSection(current, usApproach, usFallback);
		if (!definition) {
			return { applicableSections: [-1], sections: [] };
		}
		const values = resolveSessionUSSectionValues(
			definition,
			current,
			kernel,
			mspaMode
		);
		return {
			applicableSections: [definition.id],
			sections: [
				{
					encoded: encodeUSSection(definition, values),
					id: definition.id,
					parsed: definition.gpc
						? [
								values.core,
								{ Gpc: values.gpc, SubsectionType: GPC_SUBSECTION_TYPE },
							]
						: [values.core],
					prefix: definition.prefix,
				},
			],
		};
	};

	const sync = (): void => {
		if (disposed) {
			return;
		}
		if (session) {
			const reader = getSessionTCFReader(session);
			if (reader !== boundTcfReader) {
				unsubscribeTcf?.();
				unsubscribeTcf = null;
				boundTcfReader = reader;
				if (reader) {
					unsubscribeTcf = reader.subscribe(sync);
				}
			}
		}
		const visible = isVisible(session);
		const current = session;
		const readySession =
			current !== null && current.status !== 'pending' ? current : null;
		const resolved = readySession ? resolveSections(readySession, sync) : null;
		const waitingForTcf =
			readySession !== null &&
			tcf &&
			hasGppAdapter(readySession.adapters) &&
			findTcfAdapter(readySession.adapters) !== null &&
			!currentTCString(readySession);
		published = {
			...published,
			...resolved,
			cmpDisplayStatus: visible ? 'visible' : 'hidden',
			cmpId: resolveCmpId(session),
			signalStatus:
				resolved && !visible && !waitingForTcf ? 'ready' : 'not ready',
		};
		api.publish(published);
	};

	const attachSession = (attached: ConsentSession): void => {
		if (disposed || (session === attached && unsubscribeSession !== null)) {
			return;
		}
		session = attached;
		unsubscribeSession = attached.subscribe(sync);
		sync();
	};

	if (session) {
		attachSession(session);
	} else if (kernel) {
		unsubscribeKernelSession = onKernelSession(kernel, attachSession);
	}
	if (kernel) {
		unsubscribeKernel = kernel.subscribe(sync);
	}

	sync();

	return {
		dispose: () => {
			if (disposed) {
				return;
			}
			disposed = true;
			unsubscribeSession?.();
			unsubscribeKernelSession?.();
			unsubscribeKernel?.();
			unsubscribeTcf?.();
			const owner = api.isInstalled();
			api.destroy();
			if (owner) {
				destroyGPPStub();
			}
		},
		getGPPString: () => api.getPingData().gppString,
		getPingData: (): GPPPingData => api.getPingData(),
	};
};
