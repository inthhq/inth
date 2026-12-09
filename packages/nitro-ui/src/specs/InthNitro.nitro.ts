/**
 * Nitro v1 HybridObject spec for the Inth native consent cores.
 *
 * Nitrogen reads this file during `nitro-ui prepare` and generates the Swift
 * protocol (`HybridInthNitroSpec`), the Kotlin abstract class
 * (`HybridInthNitroSpec`), C++ JSI/JNI bridges, and the `#nitro/InthNitro`
 * JavaScript entrypoint.
 *
 * Every structured payload crosses the bridge as a JSON string matching
 * `packages/native-protocol/CONTRACT.md`, so Swift, Kotlin, and JavaScript
 * share one wire encoding.
 */

import { Android, iOS } from 'nitro-core';
import type { HybridObject } from 'nitro-core';

export * from '#nitro/InthNitro';

/** Handle returned by native event and lifecycle subscriptions. */
export interface InthEventSubscription {
	remove: () => void;
}

/**
 * The native module surface implemented by `HybridInthNitro` on iOS (Swift)
 * and Android (Kotlin).
 *
 * `getBootstrap`, `getSnapshot`, `getWebViewConsent`, `getTrackingAuthorization`,
 * and `isAppActive` are synchronous and non-blocking.
 */
@iOS({ implementation: { className: 'HybridInthNitro' }, language: 'swift' })
@Android({
	implementation: { className: 'HybridInthNitro' },
	language: 'kotlin',
})
export declare class InthNitro extends HybridObject {
	public constructor();

	/** Handshake payload as a JSON-encoded `BootstrapPayload`. */
	getBootstrap(): string;
	/** Current snapshot as a JSON-encoded `ConsentSnapshot`. */
	getSnapshot(): string;
	/** WebView consent as JSON `{ state, token, key }`. */
	getWebViewConsent(): string;
	/** Platform tracking authorization as a JSON-encoded `TrackingAuthorizationPayload`. */
	getTrackingAuthorization(): string;
	/** Whether the host application is currently foreground-active. */
	isAppActive(): boolean;
	/** Record that the current notice was dismissed. Synchronous and local. */
	dismissNotice(): void;
	/**
	 * Declare categories used at runtime (JSON array of category names), so a
	 * category-only policy's choice controls offer them. Synchronous and local.
	 */
	registerConsentCategories(categories: string): void;
	/**
	 * Have VoiceOver or TalkBack speak `message`, as a consent banner opens over
	 * the app. Does nothing when no screen reader runs. Synchronous.
	 */
	announceForAccessibility(message: string): void;
	/**
	 * Tell VoiceOver a full-screen consent surface replaced what was on screen,
	 * speaking `message`, so the reader starts on the new screen. TalkBack
	 * speaks `message`. Does nothing when no screen reader runs. Synchronous.
	 */
	announceScreenChange(message: string): void;

	/** Apply a consent action (`CommitIntent` JSON -> `CommitResult` JSON). */
	commit(intent: string): Promise<string>;
	/** Replace geographic, language, or GPC overrides (`NativeOverridesInput` JSON). */
	setOverrides(overrides: string): Promise<void>;
	/** Re-resolve policy, re-evaluate, and retry the offline queue. */
	refresh(): Promise<void>;
	/** Attach an external id to the subject, optionally linking with an identity token and provider. */
	identify(
		externalId: string,
		identityToken?: string,
		identityProvider?: string
	): Promise<void>;
	/** Tell native whether JavaScript registered an `onIdentityTokenExpired` handler (`{"enabled": boolean}`). */
	setIdentityTokenRefresh(settings: string): void;
	/** Answer a native `identityTokenExpired` request by id with a fresh token, or omit to drop signed-in state. */
	answerIdentityTokenRefresh(requestId: string, token?: string): Promise<void>;
	/** Detach the external id without wiping consent. */
	logout(): Promise<void>;
	/** Wipe stored consent and return the device to first-launch state. */
	reset(): Promise<void>;

	/** Ask the platform for tracking authorization (ATT on iOS; rejects on Android). */
	requestTrackingAuthorization(): Promise<string>;
	/** Ask the platform for tracking authorization with JSON options. */
	requestTrackingAuthorizationWithOptions(options: string): Promise<string>;

	/** Open the stock native consent prompt (SwiftUI on iOS, Compose on Android). */
	presentConsentPrompt(privacyPolicyURL: string): Promise<string>;
	/** Open stock native privacy preferences. */
	presentPreferences(privacyPolicyURL: string): Promise<string>;
	/** Request dismissal of a native presenter session. */
	closeConsentPresenter(sessionId: string): Promise<void>;
	/** Hand native the provider's auto-present settings (`NativeAutoPresentSettings` JSON). */
	configureAutoPresent(settings: string): Promise<void>;

	/** Store the contract-2 session's gate state for the native pre-JS gate. */
	setSessionGateState(state: string): Promise<void>;
	/** Remove the stored contract-2 gate state. */
	clearSessionGateState(): Promise<void>;
	/** Show or update the stock native screens for a contract-2 session. */
	showSessionScreen(screen: string): Promise<void>;
	/** Dismiss the contract-2 native screens without recording an act. */
	closeSessionScreen(): Promise<void>;
	/** Answer a contract-2 native screen intent by id. */
	answerSessionIntent(id: string, payload: string): Promise<void>;

	/** Subscribe to native consent, error, presenter, and session screen events. */
	addListener(
		eventName: string,
		listener: (payload: string) => void
	): InthEventSubscription;
	/** Subscribe to host app foreground-active transitions (replaces RN `AppState`). */
	addAppActiveListener(listener: () => void): InthEventSubscription;
}
