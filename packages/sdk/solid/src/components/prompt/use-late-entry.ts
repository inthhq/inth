import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';
import { createMemo, isHydrating } from 'solid-js';
import type { Accessor } from 'solid-js';

interface Entry {
	shown: boolean;
	late: boolean;
}

/**
 * Whether a banner that shows now arrives after the page has painted.
 *
 * Decided once each time `shown` turns on and held while it stays on, so
 * an update never restarts the entry. A banner hydrated from server HTML
 * is part of the first paint: the hook answers `false` for it, which also
 * keeps the markup matching the server's.
 *
 * @param shown - Whether the banner is rendered.
 * @returns An accessor of whether to mark the mount `data-entry="late"`.
 *
 * @internal
 */
export const useLateEntry = function useLateEntry(
	shown: Accessor<boolean>
): Accessor<boolean> {
	const hydrating = isHydrating();
	const entry = createMemo<Entry>((previous) => {
		const now = shown();
		if (previous?.shown === now) {
			return previous;
		}
		const hydrated = previous === undefined && hydrating;
		return { late: now && !hydrated && isLateEntry(), shown: now };
	});
	return () => entry().late;
};
