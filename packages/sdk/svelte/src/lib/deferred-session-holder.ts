import { getContext, setContext } from 'svelte';

import type { SessionStore } from './session-binding';

const DEFERRED_SESSION_HOLDER_KEY = Symbol('inth-deferred-session-holder');

/** Reactive holder populated once the deferred SPA consent engine attaches. @internal */
export interface DeferredSessionHolder {
	readonly current: SessionStore | null;
	readonly wake?: () => void;
}

/** @internal */
export const setDeferredSessionHolder = function setDeferredSessionHolder(
	holder: DeferredSessionHolder
): void {
	setContext(DEFERRED_SESSION_HOLDER_KEY, holder);
};

/** @internal */
export const getDeferredSessionHolder =
	function getDeferredSessionHolder(): DeferredSessionHolder | null {
		return (
			getContext<DeferredSessionHolder | undefined>(
				DEFERRED_SESSION_HOLDER_KEY
			) ?? null
		);
	};
