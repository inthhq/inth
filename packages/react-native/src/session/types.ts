/**
 * The contract-2 consent session as this package reads it.
 *
 * The session itself is `@inth/sdk/session`'s, created by
 * `createNativeConsentSession` in `@inth/react-native/session`. Everything
 * else in this package (the provider, the hooks, the stock components) talks
 * to it through this interface, declared by structure so the main entry never
 * names a web package. `__tests__/session-protocol.type-test.ts` checks that
 * the real session satisfies it.
 */

import type { PressResult, SessionCommandSource } from '../protocol/commit';
import type {
	ClientPolicy,
	Envelope,
	FirstLayer,
	RecordV4,
	SessionActivity,
	SessionMirror,
	SessionStatus,
	SessionView,
} from '../protocol/snapshot';
import type { AllConsentNames } from '../protocol/vocabulary';

/** `has(purpose)`, `has({ service })` or `has({ service, operation })`. */
export type HasTarget =
	| AllConsentNames
	| { readonly service: string }
	| { readonly service: string; readonly operation: string };

/** What a press may carry beyond the control id. */
export interface PressOptions {
	/** The surface the press came from; hooks default to `custom-ui`. */
	source?: SessionCommandSource;
	/** Early taps keep the original time (epoch milliseconds). */
	actionAt?: number;
	/** The value for a switch-like control (objection, step, switches). */
	value?: boolean;
	/** For a right link: which right, and whether the press lifts it. */
	right?: string;
	lift?: boolean;
	/** The revision the view showed; a mismatch returns `stale-view`. */
	viewRevision?: string;
}

/** One gate with the reasons it is closed. */
export interface SessionGateResult {
	readonly open: boolean;
	readonly reasons: readonly { readonly kind: string }[];
	readonly nextChangeAt: string | null;
}

/** The `/init` wording the session holds: `[slot, text, locked, lang]` rows. */
export interface SessionWording {
	readonly default: string;
	readonly language: string;
	readonly offer: readonly string[];
	readonly placeholders?: Readonly<Record<string, readonly string[]>>;
	readonly slots: readonly (readonly [string, string, boolean, string])[];
	readonly templateSet: string;
}

/** A service `/init` declared, with its vendor. */
export interface SessionService {
	readonly id: string;
	readonly operations: readonly string[];
	readonly purpose: AllConsentNames;
	readonly vendor: {
		readonly id: string;
		readonly name: string;
		readonly legalName?: string;
		readonly privacyPolicyUrl?: string;
	};
}

/** The parts of the `/init` response the surfaces read. */
export interface SessionPolicyView {
	readonly policy: ClientPolicy;
	readonly wording: SessionWording;
	readonly services: readonly SessionService[];
	readonly legalLinks: Readonly<Record<string, string>>;
	readonly registration: 'known' | 'unknown' | 'none';
}

/** The contract-2 consent session (impl/sdk.md §3.4). */
export interface ConsentSession {
	readonly status: SessionStatus;
	readonly contract: 1 | 2;
	readonly policy: ClientPolicy | null;
	readonly view: SessionPolicyView | null;
	readonly envelope: Envelope | null;
	readonly firstLayer: FirstLayer;
	readonly gates: ReadonlyMap<string, SessionGateResult>;
	readonly state: SessionMirror;
	readonly record: RecordV4;
	readonly subjectId: string;
	start: () => Promise<void>;
	has: (target: HasTarget) => boolean;
	/** Advisory: whether no exercised right or active signal blocks the activity. */
	allows: (activity: SessionActivity) => boolean;
	gate: (target: HasTarget) => SessionGateResult;
	press: (control: string, options?: PressOptions) => Promise<PressResult>;
	/** Stage a switch; nothing is recorded until `save`. */
	set: (control: string, value: boolean) => void;
	save: (options?: PressOptions) => Promise<PressResult>;
	dismiss: (how: 'close' | 'continue') => Promise<PressResult>;
	acknowledge: (
		options?: PressOptions & { notice?: string }
	) => Promise<PressResult>;
	markDelivered: (target: string) => void;
	setLanguage: (tag: string) => Promise<void>;
	identify: (identityToken: string) => Promise<void>;
	flush: () => Promise<void>;
	clear: () => Promise<void>;
	subscribe: (listener: (view: SessionView) => void) => () => void;
}
