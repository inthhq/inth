import type { ConsentSnapshot } from './consent-snapshot.model';
import type {
	ConsentState,
	OptionalConsentCategory,
} from './consent-vocabulary.model';

/**
 * Bodies of the `snapshot` and `initialized` events.
 *
 * Neither carries a snapshot. The core emits the new revision and JavaScript
 * pulls with `getSnapshot()` only when a mounted subscriber needs it.
 */

/** The `snapshot` event: a committed change reached this revision. */
export interface NativeSnapshotEvent {
	readonly revision: number;
	/** Always `true`: the event exists because the snapshot moved. */
	readonly dirty: boolean;
}

/** The `initialized` event, sent once when the first policy resolves. */
export interface NativeInitializedEvent extends NativeSnapshotEvent {
	readonly ready: boolean;
	readonly policyPending: boolean;
}

/**
 * Body of the `identityTokenExpired` event: native needs a fresh signed
 * identity token from JavaScript for this request id.
 */
export interface NativeIdentityTokenExpiredEvent {
	readonly requestId: string;
}

/**
 * Body sent to `setIdentityTokenRefresh`: whether JavaScript has registered an
 * `onIdentityTokenExpired` callback.
 */
export interface NativeIdentityTokenRefreshSettings {
	readonly enabled: boolean;
}

/** Where a consent action came from. Web's `SaveUISource`. */
export const SAVE_UI_SOURCES = ['none', 'banner', 'dialog', 'widget'] as const;

/** One of {@link SAVE_UI_SOURCES}. */
export type SaveUISource = (typeof SAVE_UI_SOURCES)[number];

/** A prompt surface whose impression the core records. Web's `PromptSurface`. */
export const PROMPT_SURFACES = ['banner', 'dialog'] as const;

/** One of {@link PROMPT_SURFACES}. */
export type PromptSurface = (typeof PROMPT_SURFACES)[number];

/** The kind of a recorded choice. Web's `consentAction`. */
export const CONSENT_ACTIONS = ['all', 'necessary', 'custom'] as const;

/** One of {@link CONSENT_ACTIONS}. */
export type ConsentAction = (typeof CONSENT_ACTIONS)[number];

/** The experiment arm a person was assigned. Web's `ExperimentAssignment`. */
export interface ConsentExperimentAssignment {
	readonly id: string;
	readonly arm: string;
	readonly assignedBy: 'host' | 'inth';
}

/**
 * Web's `choice:recorded`: an accept, reject, save or close recorded a
 * decision for at least one optional category. Opt-out and opt-in send none.
 */
export interface ChoiceRecordedEvent {
	/** The snapshot JavaScript holds when it hears the event, at or after the choice. */
	readonly snapshot: ConsentSnapshot;
	/** Optional categories this action decided, sorted by name. */
	readonly confirmed: readonly OptionalConsentCategory[];
	/** Epoch milliseconds of the action. */
	readonly actionAt: number;
	/** The surface the action is attributed to; `none` for code or a custom UI. */
	readonly uiSource: SaveUISource;
	/** `all` for accept all, `necessary` for reject all or a close, else `custom`. */
	readonly consentAction: ConsentAction;
	/** Milliseconds from the surface's first impression to the action, when known. */
	readonly timeToDecisionMs?: number;
	/** The experiment arm, once the banner was shown. */
	readonly experiment?: ConsentExperimentAssignment;
}

/** Web's `surface:shown`: the banner became visible. Count these as impressions. */
export interface SurfaceShownEvent {
	readonly surface: PromptSurface;
	/** Epoch milliseconds of the impression, the same value as `snapshot.surfaceShownAt`. */
	readonly shownAt: number;
	/** The snapshot JavaScript holds when it hears the event. */
	readonly snapshot: ConsentSnapshot;
	readonly experiment?: ConsentExperimentAssignment;
}

/** Web's `permissions:changed`: `effectivePermissions` changed by value. */
export interface PermissionsChangedEvent {
	/** The snapshot JavaScript holds when it hears the event. */
	readonly snapshot: ConsentSnapshot;
	/** The permissions before the change. */
	readonly previous: ConsentState;
}

/** The consent events and their payloads, by native event name. */
export interface ConsentEventMap {
	readonly choiceRecorded: ChoiceRecordedEvent;
	readonly surfaceShown: SurfaceShownEvent;
	readonly permissionsChanged: PermissionsChangedEvent;
}

/**
 * A consent event as it crosses the bridge: the web payload without its
 * `snapshot`, plus the `revision` of the snapshot it follows. The client adds
 * the snapshot it pulls, as for the `snapshot` event.
 */
export type NativeConsentEvent<Name extends keyof ConsentEventMap> = Omit<
	ConsentEventMap[Name],
	'snapshot'
> & { readonly revision: number };
