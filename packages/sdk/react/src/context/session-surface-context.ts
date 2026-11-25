'use client';

import type { PresentationAction } from '@inth/sdk/engine';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { createContext, useContext } from 'react';

/** The contract-2 session members the stock components use. */
export interface ReactConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/** A ref callback that binds or observes one element; make one per element instance. */
export type ElementRef = (element: Element | null) => void;

/**
 * What `ConsentSessionProvider` gives the stock components: the shared
 * controller's state (impl/sdk.md §4.2) and its actions, each bound to the
 * view this state rendered (§3.4 rule 3).
 */
export interface SessionSurface extends SurfaceState {
	readonly session: ReactConsentSession;
	readonly controller: SurfaceController;
	act: (action: PresentationAction, source: SessionSource) => void;
	press: (
		control: string,
		options?: { source?: SessionSource; value?: boolean }
	) => void;
	pressRight: (control: string, source: SessionSource, right?: string) => void;
	lift: (control: string, right?: string) => void;
	confirmLift: () => void;
	cancelLift: () => void;
	close: () => void;
	toggle: (control: string, value: boolean) => void;
	openSettings: () => void;
	/** A new ref callback binding an element to `control` for the render check. */
	bindRef: (control: string) => ElementRef;
	/** A new ref callback delivering `carrier`'s notices once the element is visible. */
	carrierRef: (carrier: CarrierId) => ElementRef;
}

export const SessionSurfaceContext = createContext<SessionSurface | null>(null);

/** The session surface, or `null` outside `ConsentSessionProvider` (contract 1). */
export const useSessionSurface = (): SessionSurface | null =>
	useContext(SessionSurfaceContext);
