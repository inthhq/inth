/**
 * Binds the GPP CMP API to a policies session kernel.
 *
 * @packageDocumentation
 */

import type { AllConsentNames, ConsentKernel } from '@inth/sdk-core';
import type { ConsentRuntimeGPPFactoryOptions } from '@inth/sdk-core/runtime';

import { createSessionGPP } from '../session/create-session-gpp';
import type { GPPParsedSubsection, GPPPingData } from './gpp-api.model';
import { parseTCFEUSection } from './parse-tcf-eu-section';
import type {
	GPPMspaMode,
	GPPUSApproach,
	GPPUSFallback,
} from './us-section.model';

/**
 * Options for {@link createGPP}. The same options the runtime's `gpp`
 * option takes, plus the kernel.
 */
export interface CreateGPPOptions extends ConsentRuntimeGPPFactoryOptions {
	/** The consent kernel to read choices from. */
	kernel: ConsentKernel;
	/**
	 * CMP ID reported by `ping`. Defaults to the IAB CMP ID the policy holds,
	 * else `1` (unregistered).
	 */
	cmpId?: number;
	/** How US visitors are signalled. Default: `'state'`. */
	usApproach?: GPPUSApproach;
	/**
	 * Under the state approach, the section for a US visitor whose region is
	 * unknown or whose state has no section Inth encodes. Default: `'usnat'`.
	 */
	usFallback?: GPPUSFallback;
	/** MSPA mode for covered transactions. */
	mspaMode?: GPPMspaMode;
	/** Retained for caller compatibility; policies sessions derive opt-out rights from the policy. */
	optOutCategories?: readonly AllConsentNames[];
	/**
	 * Add the TCF EU section, carrying the TC String the IAB TCF CMP
	 * confirmed, under an `iab` policy. Default: `true`.
	 */
	tcf?: boolean;
}

/** Handle returned by {@link createGPP} and {@link createSessionGPP}. */
export interface GPPHandle {
	/** The current GPP string, or `''` when no section is present. */
	getGPPString: () => string;
	/** The data `__gpp('ping')` returns now. */
	getPingData: () => GPPPingData;
	/**
	 * Removes subscriptions and, while this instance still owns `__gpp`,
	 * the API, the stub and the frame bridge.
	 */
	dispose: () => void;
}

/** Collaborators {@link createGPPRuntime} takes, so tests can control them. */
export interface GPPRuntimeDependencies {
	/** Decodes a TC String into its parsed `tcfeuv2` subsections. */
	parseTCFEUSection: (tcString: string) => Promise<GPPParsedSubsection[]>;
}

/**
 * Says so when a caller passes an option the policies session does not read.
 * Without it the caller gets a different signal from the one they configured
 * and nothing tells them.
 */
const warnIgnoredOptions = function warnIgnoredOptions(
	options: CreateGPPOptions
): void {
	if (options.optOutCategories !== undefined) {
		// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
		console.warn(
			"@inth/sdk/iab/gpp: `optOutCategories` is ignored with the policies contract. An opt-out is reported from the policy's rights and signals."
		);
	}
};

/**
 * {@link createGPP} with its collaborators supplied.
 *
 * @internal
 */
export const createGPPRuntime = function createGPPRuntime(
	options: CreateGPPOptions,
	dependencies: GPPRuntimeDependencies
): GPPHandle {
	warnIgnoredOptions(options);
	return createSessionGPP(options, dependencies);
};

/**
 * Mounts the IAB GPP 1.1 CMP API against a policies session kernel:
 * installs `window.__gpp` and keeps the GPP string in step with session state.
 */
export const createGPP = function createGPP(
	options: CreateGPPOptions
): GPPHandle {
	warnIgnoredOptions(options);
	return createSessionGPP(options, { parseTCFEUSection });
};
