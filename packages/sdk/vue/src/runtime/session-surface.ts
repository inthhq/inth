import type { PresentationAction } from '@inth/sdk/engine';
import type {
	ControllerSession,
	SurfaceController,
	SurfacePressResult,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { inject, shallowRef } from 'vue';
import type { Ref } from 'vue';

import type { SessionParts } from './session-parts';
import { symbolSessionSurface } from './utils/symbols';

/** The contract-2 session members the stock components use. */
export interface VueConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/** A function template ref: Vue calls it with the element, or a component instance, and with `null`. */
export type SessionRef = (element: unknown) => void;

/**
 * What `provideConsentSession` gives the stock components: the shared
 * controller's state (impl/sdk.md §4.2) and its actions, each bound to the
 * view this state rendered (§3.4 rule 3). Every action the Vue components
 * take goes through these.
 */
export interface SessionSurface extends SurfaceState {
	readonly session: VueConsentSession;
	readonly controller: SurfaceController;
	readonly parts: SessionParts;
	act: (action: PresentationAction, source: SessionSource) => void;
	press: (
		control: string,
		options?: { source?: SessionSource; value?: boolean }
	) => Promise<SurfacePressResult>;
	pressRight: (control: string, source: SessionSource, right?: string) => void;
	lift: (control: string, right?: string) => void;
	confirmLift: () => void;
	cancelLift: () => void;
	close: () => void;
	toggle: (control: string, value: boolean) => void;
	openSettings: () => void;
}

const NO_SESSION: Readonly<Ref<SessionSurface | null>> = shallowRef(null);

/** The session surface; its value is `null` without a provided session (contract 1). */
export const useSessionSurface = (): Readonly<Ref<SessionSurface | null>> =>
	inject(symbolSessionSurface, NO_SESSION);
