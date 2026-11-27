import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { inject, shallowRef } from 'vue';
import type { Ref } from 'vue';

import type { SessionParts } from './session-parts';
import { symbolSessionSurface } from './utils/consent-symbols.model';

/** The policies session members the stock components use. */
export interface VueConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/** A function template ref: Vue calls it with the element, or a component instance, and with `null`. */
export type SessionRef = (element: unknown) => void;

/**
 * What the main `inth` plugin (or `provideConsentSession`) gives the stock
 * components: the shared controller's state. Act through the bound action sets
 * it carries: `banner.actions` (source `banner`), `actions` (settings,
 * `dialog`) and `persistent.actions` (`widget`), each with `.as(source)` for
 * another source.
 */
export interface SessionSurface extends SurfaceState {
	readonly session: VueConsentSession;
	readonly controller: SurfaceController;
	readonly parts: SessionParts;
	/** Opens and closes the stock settings (`activeUI: 'dialog'`). */
	readonly host: SurfaceHost;
	openSettings: () => void;
}

const NO_SESSION: Readonly<Ref<SessionSurface | null>> = shallowRef(null);

/** The session surface, or `null` before the policy arrives. */
export const useSessionSurface = (): Readonly<Ref<SessionSurface | null>> =>
	inject(symbolSessionSurface, NO_SESSION);

/** Replaced by the app's bundler. */
declare const process: { env: { NODE_ENV?: string } };
const warnedHostText = new Set<string>();

/**
 * Reports, once per component and prop, host text given to a stock
 * component: a warning in development, ignored either way. Every word comes
 * from the active policy; the project's `wording` is where a site changes it.
 */
export const ignoreHostText = function ignoreHostText(
	component: string,
	props: Readonly<Record<string, unknown>>
): void {
	if (process.env.NODE_ENV === 'production') {
		return;
	}
	for (const [prop, value] of Object.entries(props)) {
		const key = `${component}:${prop}`;
		if (value === undefined || value === null || warnedHostText.has(key)) {
			continue;
		}
		warnedHostText.add(key);
		console.warn(
			`[inth] ${component}'s \`${prop}\` is ignored: every word comes from the active policy. Change it with the project's wording instead.`
		);
	}
};
