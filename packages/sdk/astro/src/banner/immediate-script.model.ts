/**
 * Determines whether any configured script must run immediately at first paint
 * (such as `alwaysLoad: true` or a `necessary` script), rather than waiting
 * for consent to be granted.
 *
 * @internal
 */

import type { Script } from '@inth/sdk/engine';
import type { FirstPaintPayload } from '@inth/sdk/server';
import { firstPaintGateView, firstPaintViewHas } from '@inth/sdk/session';

const OPT_IN_DEFAULT_FIRST_PAINT = {
	firstLayer: 'choice',
	open: ['purpose:necessary'],
	operations: [
		'purpose:necessary',
		'purpose:functionality',
		'purpose:experience',
		'purpose:analytics',
		'purpose:marketing',
	],
} as unknown as FirstPaintPayload;

/**
 * Returns `true` if any script in `scripts` must execute immediately under
 * `firstPaint` (or under a fresh opt-in choice banner when `firstPaint` is
 * `null`). Consent-gated scripts waiting on optional categories (`analytics`,
 * `measurement`, `marketing`, `functionality`, `experience`) return `false`
 * so the consent engine can remain deferred until consent is granted or the
 * visitor interacts.
 *
 * @internal
 */
export const hasImmediateScript = function hasImmediateScript(
	scripts: readonly Script[] | undefined,
	firstPaint: FirstPaintPayload | null | undefined
): boolean {
	if (!scripts || scripts.length === 0) {
		return false;
	}
	const view = firstPaintGateView(firstPaint ?? OPT_IN_DEFAULT_FIRST_PAINT);
	return scripts.some((script) => {
		if (script.alwaysLoad === true) {
			return true;
		}
		if (script.service) {
			const target = script.operation
				? { operation: script.operation, service: script.service }
				: { service: script.service };
			if (firstPaintViewHas(view, target)) {
				return true;
			}
		}
		if (script.purpose && firstPaintViewHas(view, script.purpose)) {
			return true;
		}
		if (script.category && firstPaintViewHas(view, script.category)) {
			return true;
		}
		return false;
	});
};
