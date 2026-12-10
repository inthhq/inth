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

import { firstPaintGateView, firstPaintViewHas } from '@inth/sdk/session';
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
	SurfaceRowView,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';

import type {
	ElementRef,
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';

import { sessionParts } from './links';

const NOOP_ELEMENT_REF: ElementRef = () => undefined;
const NOOP_UNSUB = () => undefined;

const applyDraftToRows = (
	rows: readonly SurfaceRowView[],
	draft: ReadonlyMap<string, boolean>
): readonly SurfaceRowView[] =>
	draft.size === 0
		? rows
		: rows.map((row) => ({
				...row,
				checked: draft.get(row.id) ?? row.checked,
				children: applyDraftToRows(row.children, draft),
			}));

/**
 * Builds a read-only `SessionSurface` from a server `FirstPaintSurfaceData`
 * projection so SSR and first client render before `/init` match byte-for-byte.
 *
 * @internal
 */
export const buildFirstPaintSurface = function buildFirstPaintSurface(
	data: FirstPaintSurfaceData,
	firstPaint: FirstPaintPayload,
	setActiveUI: (ui: 'none' | 'banner' | 'dialog') => void,
	onEarlyAct?: (
		action: Parameters<SessionSurface['actions']['acted']>[0],
		host: SurfaceHost,
		at?: number
	) => Promise<boolean>,
	earlyDraft?: {
		draft: ReadonlyMap<string, boolean>;
		onToggle: (control: string, value: boolean) => void;
	},
	onEarlyPressRight?: SessionSurface['persistent']['actions']['pressRight']
): SessionSurface {
	const rawEnvelope = data.envelope as FirstPaintInput['envelope'];
	const input: FirstPaintInput = {
		envelope: rawEnvelope
			? { ...rawEnvelope, firstLayer: firstPaint.firstLayer }
			: null,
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
			return firstPaintViewHas(gateView, target as HasTarget | LegacyCondition);
		},
		markDelivered: () => undefined,
		pendingOptBackIns: [],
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
	});
	inertController.dispose();
	const controllerWithEarlyTap = onEarlyAct
		? {
				...inertController,
				replayTap: (
					tap: { action: string; at: number; prompt: string | null },
					targetHost: SurfaceHost
				): boolean => {
					const expectedPrompt = input.envelope?.hash;
					if (!expectedPrompt || tap.prompt !== expectedPrompt) {
						return false;
					}
					if (tap.action === 'customize') {
						(targetHost ?? host).openSettings();
						return true;
					}
					if (
						tap.action === 'accept' ||
						tap.action === 'reject' ||
						tap.action === 'dismiss'
					) {
						void onEarlyAct(tap.action, targetHost ?? host, tap.at);
						return true;
					}
					return false;
				},
			}
		: inertController;
	const wrapEarly = (
		actions: SessionSurface['actions']
	): SessionSurface['actions'] => ({
		...actions,
		...(onEarlyAct
			? {
					act: (action, targetHost) => {
						void onEarlyAct(action, targetHost);
					},
					acted: (action, targetHost) => onEarlyAct(action, targetHost),
				}
			: undefined),
		...(earlyDraft
			? {
					toggle: (control: string, value: boolean) => {
						earlyDraft.onToggle(control, value);
					},
				}
			: undefined),
		as: (source) => wrapEarly(actions.as(source)),
	});
	const wrappedBanner = state.banner
		? { ...state.banner, actions: wrapEarly(state.banner.actions) }
		: null;
	const rowViews = earlyDraft
		? applyDraftToRows(state.rowViews, earlyDraft.draft)
		: state.rowViews;
	return {
		...state,
		actions: wrapEarly(state.actions),
		banner: wrappedBanner,
		bindRef: () => NOOP_ELEMENT_REF,
		carrierRef: () => NOOP_ELEMENT_REF,
		controller: controllerWithEarlyTap,
		host,
		openSettings: host.openSettings,
		parts: sessionParts,
		// The inert controller is disposed: a right pressed before the live
		// session waits for it.
		persistent: onEarlyPressRight
			? {
					...state.persistent,
					actions: {
						...state.persistent.actions,
						pressRight: onEarlyPressRight,
					},
				}
			: state.persistent,
		replayTaps: onEarlyAct
			? (view, own) =>
					replayEarlyTaps(
						controllerWithEarlyTap,
						own ?? host,
						view ?? undefined
					)
			: () => NOOP_UNSUB,
		rowViews,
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
		colorScheme: Parameters<typeof generatePolicyAppearanceCSS>[1];
		noStyle: boolean | undefined;
		setActiveUI: (ui: 'none' | 'banner' | 'dialog') => void;
		theme: Theme | undefined;
	}
): StreamedFirstPaint {
	const surface = buildFirstPaintSurface(data, firstPaint, options.setActiveUI);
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
