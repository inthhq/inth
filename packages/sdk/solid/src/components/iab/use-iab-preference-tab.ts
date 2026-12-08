import type { HeadlessIABPreferenceTab } from '@inth/sdk/iab/headless';
import { createSignal, runWithOwner } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useKernel } from '../../context';

/** The preference centre tab a caller asked for, shared under a provider. */
export interface IABPreferenceTab {
	/** The tab last asked for, or `null` while none was. */
	requested: Accessor<HeadlessIABPreferenceTab | null>;
	/** Counts the requests, so asking for the same tab again still counts. */
	version: Accessor<number>;
	/** Ask for a tab. An open preference centre switches to it. */
	request: (tab: HeadlessIABPreferenceTab) => void;
}

/**
 * One tab per kernel. The banner unmounts between the first layer and the
 * reopened settings, so the tab outlives both.
 */
const tabs = new WeakMap<object, IABPreferenceTab>();

const createPreferenceTab = function createPreferenceTab(): IABPreferenceTab {
	const [state, setState] = createSignal<{
		tab: HeadlessIABPreferenceTab | null;
		version: number;
	}>({ tab: null, version: 0 }, { ownedWrite: true });
	// Counted here, not from the signal: a read right after a write still
	// returns the committed value.
	let version = 0;
	return {
		request: (tab) => {
			version += 1;
			setState({ tab, version });
		},
		requested: () => state().tab,
		version: () => state().version,
	};
};

/**
 * The preference centre tab, shared by every IAB surface under one
 * provider. `useHeadlessIABConsentUI().openDialog({ tab })` asks for one;
 * the reopened banner opens on it.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useIABPreferenceTab =
	function useIABPreferenceTab(): IABPreferenceTab {
		const kernel = useKernel();
		let tab = tabs.get(kernel);
		if (!tab) {
			// Unowned, so the component that asks first does not dispose it.
			tab = runWithOwner(null, createPreferenceTab);
			tabs.set(kernel, tab);
		}
		return tab;
	};
