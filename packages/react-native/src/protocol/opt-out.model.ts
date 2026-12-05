/**
 * The opt-out commands and state, in web's shapes: `useOptOutState()` reads
 * {@link OptOutState}, `optOut()` answers {@link OptOutResult} and `optIn()`
 * answers {@link OptInResult}.
 */

import type {
	OptionalConsentCategory,
	OptOutRecord,
	OptOutRight,
} from './consent-vocabulary.model';
import type { SaveUISource } from './native-events.model';

/** How an honored opt-out was recorded or is enforced. Web's `OptOutVia`. */
export const OPT_OUT_VIAS = ['signal', 'request'] as const;

/** One of {@link OPT_OUT_VIAS}. */
export type OptOutVia = (typeof OPT_OUT_VIAS)[number];

/** Why this device cannot lift the opt-out now. Web's `OptOutLock`. */
export const OPT_OUT_LOCKS = ['gpc-active', 'held-by-account'] as const;

/** One of {@link OPT_OUT_LOCKS}. */
export type OptOutLock = (typeof OPT_OUT_LOCKS)[number];

/** Whether a held opt-out covers this device or the account. `browser` means this device. */
export const OPT_OUT_RECEIPT_SCOPES = ['browser', 'account'] as const;

/** One of {@link OPT_OUT_RECEIPT_SCOPES}. */
export type OptOutReceiptScope = (typeof OPT_OUT_RECEIPT_SCOPES)[number];

/** How a held opt-out reached this device. Web's `OptOutReceiptSource`. */
export const OPT_OUT_RECEIPT_SOURCES = [
	'click',
	'gpc',
	'account',
	'api',
] as const;

/** One of {@link OPT_OUT_RECEIPT_SOURCES}. */
export type OptOutReceiptSource = (typeof OPT_OUT_RECEIPT_SOURCES)[number];

/**
 * What an opt-out link and its receipt show. Web's `OptOutState`, as the
 * native core derives it from the policy's rights and the person's state.
 */
export interface OptOutState {
	/** The policy offers an opt-out right. */
	readonly available: boolean;
	/** A right is exercised, or a privacy signal holds one. */
	readonly honored: boolean;
	/** `request` when the person opted out, `signal` when a signal holds it. */
	readonly via: OptOutVia | null;
	/** Why this device cannot lift it now, or `null`. */
	readonly lock: OptOutLock | null;
	/** Optional categories the opt-out switches off, the deciding one first. */
	readonly categories: readonly OptionalConsentCategory[];
	/** The category that decides an opt-out under this policy, or `null`. */
	readonly decidingCategory: OptionalConsentCategory | null;
	/** Earliest time to ask the person to opt back in, epoch milliseconds. */
	readonly optInPromptAllowedAt: number | null;
	/** Same as `honored`: the receipt's name for it. */
	readonly optedOut: boolean;
	/** `account` when the person's account holds it, `browser` when only this device does. */
	readonly scope: OptOutReceiptScope | null;
	/** How it reached this device. */
	readonly source: OptOutReceiptSource | null;
	/** When it was recorded, epoch milliseconds. */
	readonly at: number | null;
	/** The request id of the opt-out this device sent, else of the latest one held. */
	readonly reference: string | null;
	/** The refused rights, in canonical order. */
	readonly rights: readonly OptOutRight[];
}

/** No policy, so nothing to offer or hold. Web's `EMPTY_OPT_OUT_STATE`. */
export const EMPTY_OPT_OUT_STATE: OptOutState = Object.freeze({
	at: null,
	available: false,
	categories: [],
	decidingCategory: null,
	honored: false,
	lock: null,
	optInPromptAllowedAt: null,
	optedOut: false,
	reference: null,
	rights: [],
	scope: null,
	source: null,
	via: null,
});

/** Why `optOut()` recorded nothing. */
export const OPT_OUT_REFUSALS = [
	'not-available',
	'not-bootstrapped',
	'queue-write-failed',
] as const;

/** One of {@link OPT_OUT_REFUSALS}. */
export type OptOutRefusal = (typeof OPT_OUT_REFUSALS)[number];

/** What `optOut()` answers. Web's `OptOutResult`. */
export type OptOutResult =
	| {
			readonly ok: true;
			/** The opt-out now held, or `null` before the backend answered for it. */
			readonly optOut: OptOutRecord | null;
			/** Whether this call exercised a right that was not exercised before. */
			readonly changed: boolean;
	  }
	| { readonly ok: false; readonly reason: OptOutRefusal };

/** Why `optIn()` lifted nothing. */
export const OPT_IN_REFUSALS = [
	'not-opted-out',
	'gpc-active',
	'held-by-account',
	'not-bootstrapped',
	'queue-write-failed',
] as const;

/** One of {@link OPT_IN_REFUSALS}. */
export type OptInRefusal = (typeof OPT_IN_REFUSALS)[number];

/** What `optIn()` answers. Web's `OptInResult`. */
export type OptInResult =
	| { readonly ok: true; readonly optOut: null }
	| { readonly ok: false; readonly reason: OptInRefusal };

/** `optIn()` as native sends it; the client adds web's `optOut: null` on success. */
export interface NativeOptInResult {
	readonly ok: boolean;
	readonly reason?: OptInRefusal;
}

/** The `optOut` and `optIn` argument: the surface the person used. */
export interface OptOutRequest {
	/** Default: the snapshot's `activeUI`; `none` records the acts as a custom UI's. */
	readonly uiSource?: SaveUISource;
}
