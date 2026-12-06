import { ref } from 'vue';
import type { Ref } from 'vue';

import type { IABPreferenceTab } from './use-consent-iab-selection';
import { useConsentKernelContext } from './use-consent-kernel';

/**
 * One tab per kernel. `InthProvider` mounts the banner and the dialog one at a
 * time, so the tab outlives both; plain Vue's `useState` stand-in drops its
 * state once no component uses it.
 */
const tabs = new WeakMap<object, Ref<IABPreferenceTab>>();

/**
 * The preference centre tab, shared by every IAB surface on the page.
 *
 * Write this ref to change the tab. `useConsentIABSelection()` returns a
 * fresh object on every read, so setting `preferenceCenterTab` on it is
 * lost. Kept out of the composables index so Nuxt does not auto-import it.
 *
 * @internal
 */
export const useIABPreferenceTab =
	function useIABPreferenceTab(): Ref<IABPreferenceTab> {
		const { kernel } = useConsentKernelContext();
		let tab = tabs.get(kernel);
		if (!tab) {
			tab = ref<IABPreferenceTab>('purposes');
			tabs.set(kernel, tab);
		}
		return tab;
	};
