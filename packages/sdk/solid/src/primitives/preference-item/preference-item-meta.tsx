import { PREFERENCE_ITEM_SLOTS } from '@inth/sdk/ui/primitives/preference-item';

import { createPreferenceItemSlot } from './create-preference-item-slot';

/** The line under the title, for a count or a short note. */
export const PreferenceItemMeta = createPreferenceItemSlot(
	PREFERENCE_ITEM_SLOTS.meta,
	'meta'
);
