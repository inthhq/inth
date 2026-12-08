import { PREFERENCE_ITEM_SLOTS } from '@inth/sdk/ui/primitives/preference-item';

import { createPreferenceItemSlot } from './create-preference-item-slot';

/** The slot between the header and the control, for a badge or a link. */
export const PreferenceItemAuxiliary = createPreferenceItemSlot(
	PREFERENCE_ITEM_SLOTS.auxiliary,
	'auxiliary'
);
