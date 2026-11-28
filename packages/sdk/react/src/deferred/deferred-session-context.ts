/**
 * What a deferred root shares with the deferred surfaces under it. Small:
 * on first load.
 *
 * @packageDocumentation
 * @internal
 */

import { createContext } from 'react';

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
	/** Publishes the engine's live `SessionSurface` and resolved theme up to the shell. */
	setSurface?: (surface: SessionSurface | null, theme?: Theme) => void;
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
