/**
 * The read-only surface a server's first paint projects, before a session
 * exists. The provider's bridge renders from it until `/init` settles; a
 * streamed consent surface renders from it once the streamed state
 * resolves. Apart from the bridge, so the banner's chunk can load it on
 * demand without the provider's module.
 *
 * @packageDocumentation
 * @internal
 */

import { firstPaintGateView, firstPaintHas } from '@inth/sdk/session';
import type {
	FirstPaintPayload,
	FirstPaintSurfaceData,
	HasTarget,
	LegacyCondition,
} from '@inth/sdk/session';
import {
	generatePolicyAppearanceCSS,
	mergePolicyAppearanceTheme,
} from '@inth/sdk/ui/theme';
import type { PolicyAppearance, Theme } from '@inth/sdk/ui/theme';
import {
	createSurfaceController,
	projectFirstPaint,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	FirstPaintInput,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';

import type {
	ElementRef,
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';

import { sessionParts } from './links';

const NOOP_ELEMENT_REF: ElementRef = () => undefined;
const NOOP_UNSUB = () => undefined;

/**
 * Builds a read-only `SessionSurface` from a server `FirstPaintSurfaceData`
 * projection so SSR and first client render before `/init` match byte-for-byte.
 *
 * @internal
 */
export const buildFirstPaintSurface = function buildFirstPaintSurface(
	data: FirstPaintSurfaceData,
	firstPaint: FirstPaintPayload,
	blockUntilChoice: boolean | undefined,
	setActiveUI: (ui: 'none' | 'banner' | 'dialog') => void,
	onEarlyAct?: (
		action: Parameters<SessionSurface['actions']['acted']>[0],
		host: SurfaceHost
	) => Promise<boolean>
): SessionSurface {
	const rawEnvelope = data.envelope as FirstPaintInput['envelope'];
	const input: FirstPaintInput = {
		envelope: rawEnvelope
			? { ...rawEnvelope, firstLayer: firstPaint.firstLayer }
			: null,
		presentation:
			blockUntilChoice === undefined ? undefined : { blockUntilChoice },
		view: data.view as FirstPaintInput['view'],
	};
	const state = projectFirstPaint(input);
	const gateView = firstPaintGateView(firstPaint);
	const host: SurfaceHost = {
		closeSettings: () => setActiveUI('none'),
		openSettings: () => setActiveUI('dialog'),
	};
	const inertSession: ReactConsentSession = {
		acknowledge: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		cancel: () => undefined,
		capture: () => null,
		confirm: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		dismiss: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		envelope: input.envelope,
		has(target: unknown): boolean {
			return firstPaintHas(gateView, target as HasTarget | LegacyCondition);
		},
		markDelivered: () => undefined,
		pendingLifts: [],
		press: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		save: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		slotText: (slot) => state.text.slot(slot),
		subscribe: () => NOOP_UNSUB,
		view: input.view,
	};
	const inertController = createSurfaceController(inertSession, {
		adapter: {
			observeVisible: () => NOOP_UNSUB,
			schedule: () => NOOP_UNSUB,
			viewportWidth: () => undefined,
			watchViewport: () => NOOP_UNSUB,
		},
		presentation: input.presentation,
	});
	inertController.dispose();
	const wrapEarly = (
		actions: SessionSurface['actions']
	): SessionSurface['actions'] =>
		onEarlyAct
			? {
					...actions,
					act: (action, targetHost) => {
						void onEarlyAct(action, targetHost);
					},
					acted: (action, targetHost) => onEarlyAct(action, targetHost),
					as: (source) => wrapEarly(actions.as(source)),
				}
			: actions;
	const wrappedBanner = state.banner
		? { ...state.banner, actions: wrapEarly(state.banner.actions) }
		: null;
	return {
		...state,
		actions: wrapEarly(state.actions),
		banner: wrappedBanner,
		bindRef: () => NOOP_ELEMENT_REF,
		carrierRef: () => NOOP_ELEMENT_REF,
		controller: inertController,
		host,
		openSettings: host.openSettings,
		parts: sessionParts,
		replayTaps: () => NOOP_UNSUB,
		session: inertSession,
	};
};

/** What a streamed consent surface renders from `firstPaint`. @internal */
export interface StreamedFirstPaint {
	surface: SessionSurface;
	/** The theme, with the policy's look merged in as the provider does. */
	theme: Theme | undefined;
	/** The session styles and the policy's look, as the provider renders them. */
	css: string;
}

/**
 * The surface, theme and styles a streamed consent surface renders from
 * `firstPaint` while the provider has no surface of its own.
 *
 * @internal
 */
export const streamedFirstPaint = function streamedFirstPaint(
	data: FirstPaintSurfaceData,
	firstPaint: FirstPaintPayload,
	options: {
		blockUntilChoice: boolean | undefined;
		colorScheme: Parameters<typeof generatePolicyAppearanceCSS>[1];
		noStyle: boolean | undefined;
		setActiveUI: (ui: 'none' | 'banner' | 'dialog') => void;
		theme: Theme | undefined;
	}
): StreamedFirstPaint {
	const surface = buildFirstPaintSurface(
		data,
		firstPaint,
		options.blockUntilChoice,
		options.setActiveUI
	);
	const appearance = data.view?.policy?.appearance as
		| PolicyAppearance
		| undefined;
	const policyCSS = options.noStyle
		? ''
		: generatePolicyAppearanceCSS(surface.appearance, options.colorScheme);
	return {
		css: policyCSS ? `${SESSION_CSS}\n${policyCSS}` : SESSION_CSS,
		surface,
		theme: appearance
			? mergePolicyAppearanceTheme(options.theme, appearance)
			: options.theme,
	};
};
