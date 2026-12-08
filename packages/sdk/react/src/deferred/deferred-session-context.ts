/**
 * What a deferred root shares with the deferred surfaces under it. Small:
 * on first load.
 *
 * @packageDocumentation
 * @internal
 */

import type { SaveUISource } from '@inth/sdk/engine';
import type { ComponentType } from 'react';
import { createContext } from 'react';

import type { PrivacyChoicesLinkProjection } from '../components/privacy-choices-link/session-privacy-choices-link.model';
import type { SessionSurface } from '../context/session-surface-context';
import type { ReactComponentSlots } from '../types/react-slots.model';
import type { Theme } from '../types/theme';
import type { BannerHold } from './banner-hold';
import type { DeferredKernelHandle } from './create-deferred-kernel';
import type { Recorded } from './recorded-promise.model';

/** Live session/policy-appearance stylesheet pushed from the engine to the shell. @internal */
export interface DeferredSessionStyle {
	readonly css: string;
	readonly id?: string;
}

/**
 * A policies session's first-layer accept or reject the root applied
 * before its engine loaded, for the engine's session to record. @internal
 */
export interface SessionTapRecord {
	choice: 'all' | 'none';
	/** Epoch milliseconds of the tap. */
	actionAt: number;
	uiSource: SaveUISource;
	/** The policy hash of the outcome the root applied. */
	policy: string;
	/** Canonical consent-choice purposes shown when the tap was made. */
	choicePurposes?: readonly string[];
}

/** One deferred root's engine load. @internal */
export interface DeferredSession {
	handle: DeferredKernelHandle;
	/** Starts loading the engine and the banner. Idempotent. */
	start: () => void;
	/** Whether the deferred engine has attached and owns the live surface. */
	readonly attached?: boolean;
	/** Projected `PrivacyChoicesLink` state from the server boot payload, before the engine attaches. */
	readonly privacyChoicesLink?: PrivacyChoicesLinkProjection;
	/** Synchronously reads the latest `SessionSurface` published by the engine, before context commits. */
	readonly getSurface?: () => SessionSurface | null;
	/** Synchronously reads the first-paint `SessionSurface` used for initial hydration. */
	readonly getFirstPaintSurface?: () => SessionSurface | null;
	/** Publishes the engine's live `SessionSurface`, resolved theme, required-links component, optional first-paint surface, and resolved component slots up to the shell. */
	setSurface?: (
		surface: SessionSurface | null,
		theme?: Theme,
		requiredLinks?: ComponentType,
		firstPaintSurface?: SessionSurface | null,
		components?: ReactComponentSlots
	) => void;
	/** Publishes the engine's live session/policy-appearance `<style>` up to the shell. */
	setStyle?: (style: DeferredSessionStyle | null) => void;
	/** The engine's module, once started and loaded. */
	engine: () => Recorded<unknown>;
	/**
	 * A value from the engine's module, such as a stock surface, read once
	 * the engine attached, so the surface hydrates against the engine's
	 * kernel. `pick` may wait for more, such as the banner's container.
	 * One read per `key`.
	 */
	surface: <Value>(
		key: string,
		pick: (engine: unknown) => Value | PromiseLike<Value>
	) => Recorded<Value>;
	/**
	 * Takes the session tap the root applied before the engine, once: the
	 * engine records it before it takes over (`DeferredEngineHost`).
	 */
	takeTap?: () => SessionTapRecord | undefined;
	/**
	 * Keeps a press on the right `PrivacyChoicesLink` names, made before
	 * the engine had a surface with an envelope, and starts the engine.
	 * Once it has one, presses there.
	 */
	pressRight?: (right: string) => void;
	/**
	 * Takes the right pressed before the engine, once: the engine presses
	 * it on its first surface with an envelope (`DeferredEngineHost`).
	 */
	takeRightPress?: () => string | undefined;
	/**
	 * Keeps the stock banner the server's markup after the engine attached,
	 * until the visitor reaches for it (`banner-hold.ts`).
	 */
	bannerHold?: BannerHold;
}

/** @internal */
export const DeferredSessionContext = createContext<DeferredSession | null>(
	null
);
DeferredSessionContext.displayName = 'InthDeferredSessionContext';
