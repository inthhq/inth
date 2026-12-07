/**
 * `__tcfapi` and `__gpp` for a page inside an Inth mobile app's WebView.
 *
 * The native document-start script (`packages/native-protocol/webview`)
 * bundles this module and calls {@link installWebViewCmpApis} with the
 * consent object it defines. Ad tags read consent only through the IAB CMP
 * APIs, so this module publishes the app's TC string and GPP string through
 * the same APIs web Inth installs: `createCMPApi` and `createGPPCmpApi`, with
 * their stubs for the `__tcfapiLocator` and `__gppLocator` frames and the
 * `postMessage` handlers that serve iframes. The app stays the authority:
 * nothing here records a choice.
 *
 * @packageDocumentation
 */

import type { CMPApi, GlobalVendorList } from '@inth/sdk-core';

import { createGPPCmpApi } from '../gpp/create-gpp-cmp-api';
import type {
	GPPCmpApi,
	GPPSectionState,
	GPPState,
} from '../gpp/create-gpp-cmp-api';
import type { GPPParsedSubsection } from '../gpp/gpp-api.model';
import { decodeGPPString, decodeUSSection } from '../gpp/gpp-decoder.model';
import {
	TCF_EU_PREFIX,
	TCF_EU_SECTION_ID,
	US_NATIONAL_SECTION,
	US_SECTIONS,
} from '../gpp/gpp-sections.model';
import { initializeGPPStub } from '../gpp/initialize-gpp-stub';
import { parseTCFEUSection } from '../gpp/parse-tcf-eu-section';
import { createCMPApi } from '../tcf/create-cmp-api';
import { initializeIABStub } from '../tcf/initialize-iab-stub';
import { decodeTCString } from '../tcf/tc-string.model';

/** The fields of the injected WebView state this module reads. */
export interface WebViewCmpState {
	readonly ready: boolean;
	readonly model: string | null;
	readonly tcString: string | null;
	readonly gppString: string | null;
	/**
	 * The app's CMP ID, for an `__tcfapi` that must answer outside TCF before
	 * any TC string named one. `null` when the app sends none.
	 */
	readonly cmpId?: number | null;
}

/** The injected consent object, as `document-start.js` defines it. */
export interface WebViewCmpSource {
	getState: () => WebViewCmpState;
	subscribe: (listener: (state: WebViewCmpState) => void) => unknown;
}

/**
 * Sections a mobile core encodes (see "IAB GPP" in
 * `packages/native-protocol/CONTRACT.md`), reported as `supportedAPIs`.
 */
const SUPPORTED_GPP_APIS = [
	`${TCF_EU_SECTION_ID}:${TCF_EU_PREFIX}`,
	`${US_NATIONAL_SECTION.id}:${US_NATIONAL_SECTION.prefix}`,
];

/** The GPP CMP ID web reports when it has no registered one. */
const UNREGISTERED_CMP_ID = 1;

/** The list an outside-TCF `__tcfapi` reports: no vendors, as web Inth's. */
const OUTSIDE_TCF_GVL = {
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
} as GlobalVendorList;

/** A registered CMP ID the state carries (2 to 4095), else `null`. */
const validCmpId = (value: number | null | undefined): number | null =>
	typeof value === 'number' &&
	Number.isInteger(value) &&
	value >= 2 &&
	value <= 4095
		? value
		: null;

type TCFApiFunction = NonNullable<Window['__tcfapi']>;

/** What the CMP API needs from a TC string before it can answer. */
interface TCStringHeader {
	cmpId: number;
	cmpVersion: number;
	tcfPolicyVersion: number;
	vendorListVersion: number;
}

const readHeader = async function readHeader(
	tcString: string
): Promise<TCStringHeader | null> {
	try {
		const decoded = await decodeTCString(tcString);
		return {
			cmpId: decoded.cmpId,
			cmpVersion: decoded.cmpVersion,
			tcfPolicyVersion: decoded.policyVersion,
			vendorListVersion: decoded.vendorListVersion,
		};
	} catch {
		return null;
	}
};

/**
 * `__tcfapi` under an `iab` model. Until the app has a TC string, the web
 * stub answers `ping` and queues every other call; the first TC string
 * installs the CMP API, which replays the queue.
 */
const createTCFBridge = function createTCFBridge() {
	let stubbed = false;
	let api: CMPApi | null = null;
	/** The API `createCMPApi` installed, under the wrapper this module adds. */
	let inner: TCFApiFunction | undefined;
	let header: TCStringHeader | null = null;
	/** Counts applied states, so an older decode never lands after a newer one. */
	let generation = 0;

	/**
	 * The CMP API answers `getVendorList` with the list it was given. The
	 * page has no vendor list, only the versions in the TC string, so it
	 * answers that the list is unavailable rather than return an empty one.
	 */
	const wrap = (installed: TCFApiFunction): TCFApiFunction => {
		// `__tcfapi` is typed per command; the wrapper passes every call on.
		const forward = installed as unknown as (...args: unknown[]) => void;
		return ((
			command: string,
			version: number,
			callback: unknown,
			parameter?: unknown
		) => {
			if (command === 'getVendorList') {
				// oxlint-disable-next-line promise/prefer-await-to-callbacks -- The TCF CMP API is callback based.
				(callback as (value: null, success: boolean) => void)(null, false);
				return;
			}
			forward(command, version, callback, parameter);
		}) as TCFApiFunction;
	};

	const install = (next: TCStringHeader): void => {
		// A replaced API hands its listeners to the new one, so restore it
		// from under the wrapper first.
		if (inner) {
			window.__tcfapi = inner;
		}
		// `createCMPApi` replays the stub's queue before the wrapper is in
		// place, so a `getVendorList` queued before the first TC string would
		// get the version-only object. Answer those here, as the wrapper does.
		const stub = window.__tcfapi;
		const queued = stub?.queue ?? [];
		// The queue's type names each command's own arguments; only the name is read here.
		const asksForList = (call: (typeof queued)[number]): boolean =>
			(call[0] as string) === 'getVendorList';
		if (stub && queued.some(asksForList)) {
			stub.queue = queued.filter((call) => !asksForList(call));
			for (const call of queued.filter(asksForList)) {
				// oxlint-disable-next-line promise/prefer-await-to-callbacks -- The TCF CMP API is callback based.
				(call[2] as (value: null, success: boolean) => void)(null, false);
			}
		}
		api = createCMPApi({
			cmpId: next.cmpId,
			// The app's CMP wrote the TC string, so `ping` reports its version,
			// not the web package's.
			cmpVersion: next.cmpVersion,
			// The versions are all `__tcfapi` reads; `getVendorList` is answered
			// by the wrapper.
			gvl: {
				tcfPolicyVersion: next.tcfPolicyVersion,
				vendorListVersion: next.vendorListVersion,
			} as GlobalVendorList,
		});
		inner = window.__tcfapi;
		if (inner) {
			window.__tcfapi = wrap(inner);
		}
		header = next;
	};

	/**
	 * TCF stopped applying before any TC string installed the CMP API: callers
	 * waiting on the stub learn that GDPR does not apply, under the app's CMP
	 * ID, as web Inth answers outside TCF.
	 */
	const installOutside = (cmpId: number): void => {
		api = createCMPApi({
			cmpId,
			gdprApplies: false,
			gvl: OUTSIDE_TCF_GVL,
		});
		inner = window.__tcfapi;
		if (inner) {
			window.__tcfapi = wrap(inner);
		}
		header = null;
	};

	const apply = async (state: WebViewCmpState): Promise<void> => {
		generation += 1;
		const current = generation;
		const applies = state.model === 'iab';
		if (applies && !stubbed) {
			stubbed = true;
			initializeIABStub();
		}
		if (!applies && stubbed && !api) {
			installOutside(validCmpId(state.cmpId) ?? 0);
		}
		// A string the app holds while it is not ready is not consent a tag may act on.
		if (!applies || !state.tcString || !state.ready) {
			// TCF stopped applying, or the app withdrew its TC string or is not ready.
			api?.updateConsent('', undefined, applies);
			return;
		}
		const next = await readHeader(state.tcString);
		if (current !== generation || !next) {
			return;
		}
		if (
			!api ||
			!header ||
			next.cmpId !== header.cmpId ||
			next.cmpVersion !== header.cmpVersion
		) {
			install(next);
		} else if (
			next.vendorListVersion !== header.vendorListVersion ||
			next.tcfPolicyVersion !== header.tcfPolicyVersion
		) {
			api.updateVendorList({
				tcfPolicyVersion: next.tcfPolicyVersion,
				vendorListVersion: next.vendorListVersion,
			} as GlobalVendorList);
			header = next;
		}
		api?.updateConsent(state.tcString, undefined, true);
	};

	return { apply };
};

/**
 * `__gpp` once the app sends a GPP string. The native core writes one only
 * when the host turned GPP on and a section applies; the sections in it are
 * the ones that apply.
 */
const createGPPBridge = function createGPPBridge() {
	let api: GPPCmpApi | null = null;
	let published: GPPState = {
		applicableSections: [-1],
		cmpDisplayStatus: 'hidden',
		cmpId: UNREGISTERED_CMP_ID,
		sections: [],
		signalStatus: 'not ready',
	};
	let generation = 0;

	const parseSection = async (
		id: number,
		prefix: string,
		encoded: string
	): Promise<GPPParsedSubsection[] | null> => {
		try {
			if (prefix === TCF_EU_PREFIX) {
				return await parseTCFEUSection(encoded);
			}
			const definition = US_SECTIONS.find((section) => section.id === id);
			return definition ? decodeUSSection(definition, encoded) : null;
		} catch {
			return null;
		}
	};

	const readSections = async (
		gppString: string
	): Promise<GPPSectionState[]> => {
		let decoded: ReturnType<typeof decodeGPPString> = [];
		try {
			decoded = decodeGPPString(gppString);
		} catch {
			return [];
		}
		const sections: GPPSectionState[] = [];
		for (const { id, prefix, encoded } of decoded) {
			if (prefix !== null) {
				sections.push({
					encoded,
					id,
					// oxlint-disable-next-line no-await-in-loop -- A mobile GPP string holds one section.
					parsed: await parseSection(id, prefix, encoded),
					prefix,
				});
			}
		}
		return sections;
	};

	const apply = async (state: WebViewCmpState): Promise<void> => {
		if (!api && !state.gppString) {
			return;
		}
		generation += 1;
		const current = generation;
		if (!api) {
			initializeGPPStub();
			api = createGPPCmpApi({
				initial: published,
				supportedAPIs: SUPPORTED_GPP_APIS,
			});
		}
		// Not ready while the sections decode, as web while a TC string does.
		published = { ...published, signalStatus: 'not ready' };
		api.publish(published);
		const sections = state.gppString ? await readSections(state.gppString) : [];
		if (current !== generation) {
			return;
		}
		const tcf = sections.find((section) => section.prefix === TCF_EU_PREFIX);
		const cmpId = tcf?.parsed?.[0]?.CmpId;
		published = {
			applicableSections:
				sections.length > 0 ? sections.map((section) => section.id) : [-1],
			cmpDisplayStatus: 'hidden',
			cmpId: typeof cmpId === 'number' ? cmpId : UNREGISTERED_CMP_ID,
			sections,
			signalStatus: state.ready ? 'ready' : 'not ready',
		};
		api.publish(published);
	};

	return { apply };
};

/**
 * Installs `__tcfapi` (under an `iab` model) and `__gpp` (once the app
 * sends a GPP string), fed from the injected state, and republishes them
 * each time the app pushes new consent. Bundled into the native WebView
 * document-start script.
 *
 * @internal
 */
export const installWebViewCmpApis = function installWebViewCmpApis(
	source: WebViewCmpSource
): void {
	if (typeof window === 'undefined') {
		return;
	}
	const tcf = createTCFBridge();
	const gpp = createGPPBridge();
	// A failure here must not reach the page as an unhandled rejection, nor
	// stop the consent object the page reads directly.
	const settle = async (task: Promise<void>): Promise<void> => {
		try {
			await task;
		} catch {
			// The CMP APIs keep their last answer.
		}
	};
	const apply = (state: WebViewCmpState): void => {
		void settle(tcf.apply(state));
		void settle(gpp.apply(state));
	};
	source.subscribe(apply);
	apply(source.getState());
};
