'use client';

import type { PresentationAction } from '@inth/sdk/engine';
import type {
	ControllerSession,
	SurfacePressOptions,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { createContext, useContext } from 'react';

/** The contract-2 session members the stock components use. */
export interface ReactConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/**
 * What `ConsentSessionProvider` gives the stock components: the shared
 * controller's state (impl/sdk.md §4.2) and its actions as React refs and
 * callbacks.
 */
export interface SessionSurface extends SurfaceState {
	readonly session: ReactConsentSession;
	act: (action: PresentationAction, source: SessionSource) => void;
	press: (control: string, options?: SurfacePressOptions) => void;
	pressRight: (control: string, source: SessionSource, right?: string) => void;
	lift: (control: string, right?: string) => void;
	close: () => void;
	toggle: (control: string, value: boolean) => void;
	cancelConfirm: () => void;
	/** A ref callback that binds `control` for the render check. */
	bind: (control: string) => (element: Element | null) => void;
	/** A ref callback that marks `targets` delivered once the element is visible. */
	deliver: (
		key: string,
		targets: readonly string[]
	) => (element: Element | null) => void;
}

/** The banner shows while its first layer is open, then for the persistent links (§4.2). */
export const hasBanner = (surface: SessionSurface): boolean =>
	surface.first !== null ||
	surface.persistent.rights.length > 0 ||
	surface.persistent.noticeAtCollection !== undefined ||
	surface.persistent.signalStatus !== undefined;

export const SessionSurfaceContext = createContext<SessionSurface | null>(null);

/** The session surface, or `null` outside `ConsentSessionProvider` (contract 1). */
export const useSessionSurface = (): SessionSurface | null =>
	useContext(SessionSurfaceContext);
