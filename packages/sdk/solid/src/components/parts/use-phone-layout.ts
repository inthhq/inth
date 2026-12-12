import { PHONE_LAYOUT_QUERY } from '@inth/sdk/engine';
import type { Accessor } from 'solid-js';

import { fromStore } from '../../utils/accessors';

const subscribePhone = function subscribePhone(
	listener: () => void
): () => void {
	if (typeof window === 'undefined' || !window.matchMedia) {
		return () => undefined;
	}
	const query = window.matchMedia(PHONE_LAYOUT_QUERY);
	query.addEventListener('change', listener);
	return () => query.removeEventListener('change', listener);
};

const readPhone = function readPhone(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof window.matchMedia === 'function' &&
		window.matchMedia(PHONE_LAYOUT_QUERY).matches
	);
};

/** The server has no viewport, so it renders the desktop layout. */
const serverPhone = (): boolean => false;

/**
 * Whether the phone layout applies. It follows the viewport as it changes;
 * a server render returns `false`, the desktop layout, and so does a
 * hydrating page until hydration has settled.
 *
 * @internal
 */
export const usePhoneLayout = function usePhoneLayout(): Accessor<boolean> {
	return fromStore(subscribePhone, readPhone, undefined, serverPhone);
};
