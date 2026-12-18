import type { V3Wording } from '@inth/sdk-schema/v3';

import type { SurfaceActions } from './envelope-surface';

interface StaticBannerWording {
	readonly rights?: { privacyChoices?: string };
	readonly slots?: V3Wording['slots'] | Record<string, string>;
	readonly trigger?: { label?: string };
}

/**
 * A matched static banner can open settings before the Vue or Svelte
 * engine loads. The link needs the policy's wording and an action list,
 * but there are no live controls to bind until the session attaches.
 */
export const staticBannerSettings = function staticBannerSettings(
	wording: StaticBannerWording | null | undefined
) {
	const slots = wording?.slots;
	const read = (name: string) =>
		Array.isArray(slots)
			? slots.find(([key]) => key === name)?.[1]
			: slots?.[name];
	const privacyChoices =
		read('link.privacy-choices') ||
		wording?.rights?.privacyChoices ||
		'Your Privacy Choices';
	return {
		settings: {
			actionGroups: [],
			controls: {},
			equal: [],
			orderedActions: ['save'],
			primaryActions: [],
		} satisfies SurfaceActions,
		slots: {
			'link.privacy-choices': privacyChoices,
			'settingsLink.label': read('settingsLink.label') || privacyChoices,
			'trigger.label': read('trigger.label') || wording?.trigger?.label || '',
		},
	};
};
