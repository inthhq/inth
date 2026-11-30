/**
 * What a deferred root shares with the deferred surfaces under it. Small:
 * on first load.
 *
 * @packageDocumentation
 * @internal
 */

import type { ComponentType } from 'react';
import { createContext } from 'react';

import type { PrivacyChoicesLinkProjection } from '../components/privacy-choices-link/session-privacy-choices-link.model';
import type { SessionSurface } from '../context/session-surface-context';
import type { Theme } from '../types/theme';
import type { DeferredKernelHandle } from './create-deferred-kernel';
import type { Recorded } from './recorded-promise.model';

/** Live session/policy-appearance stylesheet pushed from the engine to the shell. @internal */
export interface DeferredSessionStyle {
	readonly css: string;
	readonly id?: string;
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
	/** Publishes the engine's live `SessionSurface`, resolved theme, required-links component, and optional first-paint surface up to the shell. */
	setSurface?: (
		surface: SessionSurface | null,
		theme?: Theme,
		requiredLinks?: ComponentType,
		firstPaintSurface?: SessionSurface | null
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
}

/** @internal */
export const DeferredSessionContext = createContext<DeferredSession | null>(
	null
);
DeferredSessionContext.displayName = 'InthDeferredSessionContext';
