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
import type { HasTarget, LegacyCondition } from '@inth/sdk/session';
import { hasIn } from '@inth/sdk/session';
import type { SurfacePressResult } from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceLabel } from '@inth/sdk/ui/utils/envelope-surface';

import type { SerializedFirstPaint } from './first-paint.model';
import type { SvelteConsentSession } from './session-binding';

const OPEN_GATE = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: [] as const,
});
const CLOSED_GATE = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: [] as const,
});

const PENDING_PRESS: Promise<SurfacePressResult> = Promise.resolve({
	ok: false,
	reason: 'policy-pending',
});

/**
 * Builds a read-only `SvelteConsentSession` over a {@link SerializedFirstPaint}.
 *
 * @internal
 */
export const createFirstPaintSession = function createFirstPaintSession(
	firstPaint: SerializedFirstPaint
): SvelteConsentSession {
	const { envelope, experiment, experimentTheme, init, payload } = firstPaint;
	const openSet = new Set<string>(payload.open);
	const slotMap = new Map<string, SurfaceLabel>();
	for (const [slot, text, locked, lang] of init.wording.slots) {
		slotMap.set(slot, { lang, locked, text });
	}
	const gates = new Map<string, typeof OPEN_GATE | typeof CLOSED_GATE>();
	for (const op of init.policy.operations) {
		gates.set(op.id, openSet.has(op.id) ? OPEN_GATE : CLOSED_GATE);
	}
	for (const key of payload.open) {
		if (!gates.has(key)) {
			gates.set(key, OPEN_GATE);
		}
	}
	const gateSource = {
		gates,
		policy: {
			operations: init.policy.operations.map((op) => ({
				key: op.id,
				purposes: [op.purpose, ...(op.alsoServes ?? [])],
				service: op.service,
			})),
		},
	};
	const view: NonNullable<SvelteConsentSession['view']> = {
		legalLinks: init.envelopeInputs.legalLinks,
		policy: {
			duties: init.policy.duties as NonNullable<
				NonNullable<SvelteConsentSession['view']>['policy']['duties']
			>,
			hash: init.policy.hash,
			notices: init.policy.notices,
			rights: init.policy.rights,
		},
		services: init.envelopeInputs.services,
		wording: init.wording,
	};
	return {
		acknowledge: () => PENDING_PRESS,
		bind: () => () => undefined,
		cancel: () => undefined,
		capture: () => ({ envelope }),
		confirm: () => PENDING_PRESS,
		dismiss: () => PENDING_PRESS,
		envelope,
		experiment: experiment ?? null,
		experimentTheme: experimentTheme as
			| Readonly<Record<string, unknown>>
			| undefined,
		has(target: unknown) {
			return hasIn(
				gateSource as unknown as Parameters<typeof hasIn>[0],
				target as HasTarget | LegacyCondition
			);
		},
		markDelivered: () => undefined,
		pendingLifts: [],
		press: () => PENDING_PRESS,
		save: () => PENDING_PRESS,
		slotText: (slot) => slotMap.get(slot) ?? null,
		subscribe: () => () => undefined,
		view,
	};
};
