/**
 * Read-only `SvelteConsentSession` built from a server-resolved
 * {@link SerializedFirstPaint}. Used during SSR and initial hydration before
 * the live browser `ConsentSession` starts, so the server HTML and hydrated
 * DOM render the exact same envelope, container, wording, and gates with no
 * banner flash and no hydration mismatch.
 *
 * @packageDocumentation
 * @internal
 */
import { firstPaintGateView, firstPaintViewHas } from '@inth/sdk/session';
import type { HasTarget, LegacyCondition } from '@inth/sdk/session';
import type { SurfacePressResult } from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceLabel } from '@inth/sdk/ui/utils/envelope-surface';

import type { SerializedFirstPaint } from './first-paint.model';
import type { SvelteConsentSession } from './session-binding';

const PENDING_PRESS: Promise<SurfacePressResult> = Promise.resolve({
	ok: false,
	reason: 'policy-pending',
});

/** Sessions {@link createFirstPaintSession} built. */
const firstPaintSessions = new WeakSet<SvelteConsentSession>();

/**
 * Whether `session` is a read-only first-paint session, which records no
 * choice: its presses answer `policy-pending`.
 *
 * @internal
 */
export const isFirstPaintSession = (session: SvelteConsentSession): boolean =>
	firstPaintSessions.has(session);

/**
 * Builds a read-only `SvelteConsentSession` over a {@link SerializedFirstPaint}.
 *
 * @internal
 */
export const createFirstPaintSession = function createFirstPaintSession(
	firstPaint: SerializedFirstPaint
): SvelteConsentSession {
	const { envelope, experiment, experimentTheme, init, payload } = firstPaint;
	const slotMap = new Map<string, SurfaceLabel>();
	for (const [slot, text, locked, lang] of init.wording.slots) {
		slotMap.set(slot, { lang, locked, text });
	}
	const resolvedPayload =
		payload.registration === undefined
			? { ...payload, registration: init.resolution.registration }
			: payload;
	const gateView = firstPaintGateView(resolvedPayload);
	const view: NonNullable<SvelteConsentSession['view']> = {
		legalLinks: init.envelopeInputs.legalLinks,
		policy: {
			appearance: init.policy.presentation.appearance,
			hash: init.policy.hash,
			notices: init.policy.notices,
			rights: init.policy.rights,
			settings: init.policy.settings as NonNullable<
				NonNullable<SvelteConsentSession['view']>['policy']['settings']
			>,
		},
		services: init.envelopeInputs.services,
		wording: init.wording,
	};
	const session: SvelteConsentSession = {
		acknowledge: () => PENDING_PRESS,
		bind: () => () => undefined,
		cancel: () => undefined,
		capture: () => ({ envelope }),
		confirm: () => PENDING_PRESS,
		dismiss: () => PENDING_PRESS,
		envelope,
		experiment: experiment ?? null,
		experimentTheme,
		has: (target: unknown) =>
			firstPaintViewHas(gateView, target as HasTarget | LegacyCondition),
		markDelivered: () => undefined,
		pendingOptBackIns: [],
		press: () => PENDING_PRESS,
		save: () => PENDING_PRESS,
		slotText: (slot) => slotMap.get(slot) ?? null,
		subscribe: () => () => undefined,
		view,
	};
	firstPaintSessions.add(session);
	return session;
};
