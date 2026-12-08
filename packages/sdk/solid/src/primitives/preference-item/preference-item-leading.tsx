import { PREFERENCE_ITEM_SLOTS } from '@inth/sdk/ui/primitives/preference-item';

import { createPreferenceItemSlot } from './create-preference-item-slot';

/** The leading slot of the row, before the header, for an icon. */
export const PreferenceItemLeading = createPreferenceItemSlot(
	PREFERENCE_ITEM_SLOTS.leading,
	'leading'
);
