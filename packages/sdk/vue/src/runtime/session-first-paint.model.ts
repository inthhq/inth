/**
 * Serializable first-paint data resolved on the server by `resolveFirstPaint()`
 * and carried into browser hydration so SSR HTML and the first client render
 * agree with zero banner flash.
 *
 * @packageDocumentation
 * @internal
 */

import { contractTwoHas } from '@inth/sdk/engine';
import type {
	ConsentSnapshot,
	HasTarget,
	KernelOverrides,
	LegacyCondition,
} from '@inth/sdk/engine';
import type { V3InitOutput } from '@inth/sdk/schema/v3';
import type { FirstPaintPayload } from '@inth/sdk/server';
import { resolveSessionLocation, toClientPolicy } from '@inth/sdk/session';
import type { FirstPaint, V2Transport } from '@inth/sdk/session';
import {
	createSurfaceController,
	projectFirstPaint,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceEnvelope,
	SurfaceLayoutInput,
} from '@inth/sdk/ui/utils/envelope-surface';

/**
 * JSON-serializable server first paint passed from SSR to browser hydration.
 *
 * @internal
 */
export interface NuxtFirstPaint {
	readonly contract: 2;
	readonly payload: FirstPaintPayload;
	readonly envelope: FirstPaint['envelope'];
	readonly init: V3InitOutput;
	readonly now: number;
	readonly overrides?: KernelOverrides;
}

/**
 * Packs a server {@link FirstPaint} into plain JSON for the Nuxt payload.
 *
 * @internal
 */
export const toNuxtFirstPaint = function toNuxtFirstPaint(
	paint: FirstPaint,
	payload: FirstPaintPayload,
	now: number,
	overrides?: KernelOverrides
): NuxtFirstPaint {
	const packed: {
		contract: 2;
		envelope: FirstPaint['envelope'];
		init: V3InitOutput;
		now: number;
		overrides?: KernelOverrides;
		payload: FirstPaintPayload;
	} = {
		contract: 2,
		envelope: paint.envelope,
		init: paint.init,
		now,
		payload,
	};
	if (overrides && Object.keys(overrides).length > 0) {
		packed.overrides = overrides;
	}
	return packed;
};

const firstPaintView = function firstPaintView(
	init: V3InitOutput
): NonNullable<ControllerSession['view']> {
	return {
		legalLinks: init.envelopeInputs.legalLinks,
		policy: {
			appearance: init.policy.presentation.appearance,
			duties: init.policy.duties,
			hash: init.policy.hash,
			notices: init.policy.notices,
			rights: init.policy.rights,
		},
		services: init.envelopeInputs.services,
		wording: init.wording,
	};
};

/**
 * Projects a {@link NuxtFirstPaint} into the shared {@link SurfaceState} the
 * stock components render before the live browser session starts.
 *
 * Note: `paint.payload.firstLayer` already incorporates any returning visitor's
 * record v4 cookie answers (`answered` state from `resolveFirstPaint`), so a
 * returning visitor whose cookie answered the prompt gets `firstLayer: 'none'`
 * and renders no banner on SSR or hydration.
 *
 * @internal
 */
/**
 * Projects a {@link NuxtFirstPaint} into the shared {@link SurfaceState} and
 * inert {@link ControllerSession} / {@link SurfaceController} the stock
 * components render before the live browser session starts.
 *
 * @internal
 */
export const createFirstPaintSurface = function createFirstPaintSurface(
	paint: NuxtFirstPaint,
	initialSnapshot: ConsentSnapshot,
	presentation?: SurfaceLayoutInput['presentation']
): {
	state: SurfaceState;
	controller: SurfaceController;
	session: ControllerSession & { has: (target: unknown) => boolean };
} {
	const view = firstPaintView(paint.init);
	const rawEnvelope: Record<string, unknown> = {
		...paint.envelope,
		firstLayer: paint.payload.firstLayer,
	};
	if (!rawEnvelope.container && paint.init.policy.presentation?.container) {
		rawEnvelope.container = paint.init.policy.presentation.container;
	}
	if (!rawEnvelope.edgeStyle && paint.init.policy.presentation?.edgeStyle) {
		rawEnvelope.edgeStyle = paint.init.policy.presentation.edgeStyle;
	}
	const envelope = rawEnvelope as unknown as SurfaceEnvelope;
	const state = projectFirstPaint({
		envelope,
		presentation,
		view,
	});
	const refused = () =>
		Promise.resolve({ ok: false, reason: 'first-paint' as const });
	const slots = new Map(
		(view.wording?.slots ?? []).map(([id, text, locked, lang]) => [
			id,
			{ lang, locked, text },
		])
	);
	const session: ControllerSession & { has: (target: unknown) => boolean } = {
		acknowledge: refused,
		cancel: () => undefined,
		capture: () => null,
		confirm: refused,
		dismiss: refused,
		envelope,
		has: (target) =>
			contractTwoHas(initialSnapshot, target as HasTarget | LegacyCondition),
		markDelivered: () => undefined,
		pendingLifts: [],
		press: refused,
		save: refused,
		slotText: (slot) => slots.get(slot) ?? null,
		subscribe: () => () => undefined,
		view,
	};
	const controller = createSurfaceController(session, {
		adapter: {
			observeVisible: () => () => undefined,
			schedule: () => () => undefined,
			viewportWidth: () => undefined,
			watchViewport: () => () => undefined,
		},
		presentation,
	});
	return { controller, session, state };
};

export const firstPaintSurfaceState = function firstPaintSurfaceState(
	paint: NuxtFirstPaint,
	presentation?: SurfaceLayoutInput['presentation']
): SurfaceState {
	const envelope: SurfaceEnvelope = {
		...paint.envelope,
		firstLayer: paint.payload.firstLayer,
	} as unknown as SurfaceEnvelope;
	return projectFirstPaint({
		envelope,
		presentation,
		view: firstPaintView(paint.init),
	});
};

const OPEN_GATE = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([]),
});

const CLOSED_GATE = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([]),
});

/**
 * Seeds a session kernel's initial snapshot with server first-paint gates,
 * policy, wording, experiment, and first layer so composables (`useHas`,
 * `useConsent`, `useHasConsent`, `useConsentActiveUI`, `useExperiment`)
 * match the server HTML during hydration.
 *
 * @internal
 */
export const applyFirstPaintToSnapshot = function applyFirstPaintToSnapshot(
	base: ConsentSnapshot,
	paint: NuxtFirstPaint
): ConsentSnapshot {
	const policy = toClientPolicy(paint.init);
	const openSet = new Set<string>(paint.payload.open);
	const gates = new Map<
		string,
		{
			readonly nextChangeAt: string | null;
			readonly open: boolean;
			readonly reasons: readonly { readonly kind: string }[];
		}
	>(
		paint.payload.operations.map((key: string) => [
			key,
			openSet.has(key) ? OPEN_GATE : CLOSED_GATE,
		])
	);
	const effectivePermissions = {
		experience: openSet.has('purpose:experience'),
		functionality: openSet.has('purpose:functionality'),
		marketing: openSet.has('purpose:marketing'),
		measurement: openSet.has('purpose:measurement'),
		necessary: openSet.has('purpose:necessary'),
	};
	const { firstLayer } = paint.payload;
	const activeUI =
		base.externalPermissions !== undefined || firstLayer === 'none'
			? ('none' as const)
			: ('banner' as const);
	const promptRequirement =
		firstLayer === 'none'
			? ({ kind: 'none' } as const)
			: ({ kind: firstLayer, reason: 'missing' } as const);

	const location = resolveSessionLocation(
		paint.init.resolution.place.territory,
		base.location
	);
	let { experiment } = base;
	if (paint.payload.experiment !== undefined) {
		experiment = paint.payload.experiment
			? Object.freeze({
					acknowledgedDiagnostics: false,
					arm: paint.payload.experiment.arm,
					assignedBy: 'host' as const,
					id: paint.payload.experiment.id,
				})
			: null;
	}

	const overrides = paint.overrides
		? Object.freeze({ ...paint.overrides, ...base.overrides })
		: base.overrides;

	return Object.freeze({
		...base,
		activeUI,
		branding: paint.payload.branding ?? paint.init.branding ?? base.branding,
		contract: 2,
		effectivePermissions: Object.freeze(effectivePermissions),
		evaluatedAt: paint.now,
		experiment,
		experimentPending: false,
		firstLayer,
		gates,
		location,
		model: 'policy-packs',
		overrides,
		policy,
		policyPending: false,
		promptRequirement,
		registration:
			paint.payload.registration ?? paint.init.resolution.registration,
		scriptRegistry: paint.init.scriptRegistry ?? base.scriptRegistry,
		signals: Object.freeze({ gpc: paint.payload.gpc }),
		wording: paint.init.wording,
	});
};

/**
 * Wraps a {@link V2Transport} so the first `init()` call reuses the
 * server-relayed `V3InitOutput` when language and age match, avoiding a
 * redundant `/v1/consent/init` round trip during hydration.
 *
 * @internal
 */
export const withInitialInit = function withInitialInit(
	transport: V2Transport,
	initialInit: V3InitOutput
): V2Transport {
	let used = false;
	let overriddenTerritory: string | null | undefined;
	return {
		commands: (batch) => transport.commands(batch),
		impressions: transport.impressions
			? (body) => transport.impressions?.(body) ?? Promise.resolve()
			: undefined,
		init(query) {
			if (!used) {
				used = true;
				const sameLang =
					query.lang === undefined ||
					query.lang.toLowerCase() ===
						initialInit.wording.language.toLowerCase();
				const sameAge =
					query.age === undefined ||
					(query.age === 'unknown' &&
						initialInit.resolution.age.input === 'unknown');
				const sameTerritory =
					overriddenTerritory === undefined ||
					overriddenTerritory === null ||
					overriddenTerritory.toUpperCase() ===
						initialInit.resolution.place.territory?.toUpperCase();
				if (sameLang && sameAge && sameTerritory) {
					return Promise.resolve(initialInit);
				}
			}
			return transport.init(query);
		},
		invalidate: transport.invalidate
			? () => transport.invalidate?.()
			: undefined,
		setTerritory: transport.setTerritory
			? (territory) => {
					overriddenTerritory = territory;
					transport.setTerritory?.(territory);
				}
			: undefined,
		state: (request) => transport.state(request),
	};
};
