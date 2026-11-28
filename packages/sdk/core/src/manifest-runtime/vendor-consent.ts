import type { ConsentState } from '../consent-kernel.model';
import type { ScriptCallbackInfo } from '../libs/script-loader/script.model';

/**
 * Every optional category denied, `necessary` granted. Frozen: every
 * vendor the visitor turned off gets this same object.
 */
export const ALL_DENIED: ConsentState = Object.freeze({
	experience: false,
	functionality: false,
	marketing: false,
	measurement: false,
	necessary: true,
});

/**
 * The consent state a vendor's own consent API should carry. A vendor the
 * visitor turned off gets every optional category denied, whatever the
 * category state, so its consent API cannot re-enable tracking.
 */
export const signalConsents = function signalConsents(
	info: Pick<ScriptCallbackInfo, 'consents' | 'vendor'>
): ConsentState {
	return info.vendor?.granted === false ? ALL_DENIED : info.consents;
};
