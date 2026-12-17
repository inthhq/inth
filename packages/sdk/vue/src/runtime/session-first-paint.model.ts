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
	LegacyCondition,
} from '@inth/sdk/engine';
import type { V3InitOutput } from '@inth/sdk/schema/v3';
import { toClientPolicy } from '@inth/sdk/session';
import {
	createSurfaceController,
	projectFirstPaint,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceEnvelope } from '@inth/sdk/ui/utils/envelope-surface';

import { applyDeferredFirstPaintToSnapshot } from './first-paint-snapshot.model';
import type { NuxtFirstPaint } from './first-paint-snapshot.model';

export {
	applyDeferredFirstPaintToSnapshot,
	toNuxtFirstPaint,
	withInitialInit,
} from './first-paint-snapshot.model';
export type { NuxtFirstPaint } from './first-paint-snapshot.model';

/**
 * Seeds a session kernel's initial snapshot with the full server first-paint
 * `ClientPolicy`, gates, wording, experiment, and first layer. Loaded on SSR
 * and inside the deferred engine chunk.
 *
 * @internal
 */
export const applyFirstPaintToSnapshot = function applyFirstPaintToSnapshot(
	base: ConsentSnapshot,
	paint: NuxtFirstPaint
): ConsentSnapshot {
	return applyDeferredFirstPaintToSnapshot(
		base,
		paint,
		toClientPolicy(paint.init)
	);
};

const firstPaintView = function firstPaintView(
	init: V3InitOutput
): NonNullable<ControllerSession['view']> {
	return {
		legalLinks: init.envelopeInputs.legalLinks,
		policy: {
			appearance: init.policy.presentation.appearance,
			hash: init.policy.hash,
			notices: init.policy.notices,
			rights: init.policy.rights,
			settings: init.policy.settings,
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
	initialSnapshot: ConsentSnapshot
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
		pendingOptBackIns: [],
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
	});
	return { controller, session, state };
};

export const firstPaintSurfaceState = function firstPaintSurfaceState(
	paint: NuxtFirstPaint
): SurfaceState {
	const envelope: SurfaceEnvelope = {
		...paint.envelope,
		firstLayer: paint.payload.firstLayer,
	} as unknown as SurfaceEnvelope;
	return projectFirstPaint({
		envelope,
		view: firstPaintView(paint.init),
	});
};
