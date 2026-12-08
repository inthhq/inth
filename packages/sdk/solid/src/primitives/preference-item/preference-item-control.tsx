import { PREFERENCE_ITEM_SLOTS } from '@inth/sdk/ui/primitives/preference-item';

import { createPreferenceItemSlot } from './create-preference-item-slot';

/** The slot at the end of the row, for the switch. */
export const PreferenceItemControl = createPreferenceItemSlot(
	PREFERENCE_ITEM_SLOTS.control,
	'control'
);
