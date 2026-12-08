import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';

/** The policies session members the stock components use. */
export interface SolidConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/**
 * What `InthProvider` gives the stock components: the shared controller's
 * state. Act through the bound action sets it carries: `banner.actions`
 * (source `banner`), `actions` (settings, `dialog`) and
 * `persistent.actions` (`widget`), each with `.as(source)` for another
 * source.
 */
export interface SessionSurface extends SurfaceState {
	readonly session: SolidConsentSession;
	readonly controller: SurfaceController;
	/** Opens and closes the stock settings (`activeUI: 'dialog'`). */
	readonly host: SurfaceHost;
	openSettings: () => void;
}
