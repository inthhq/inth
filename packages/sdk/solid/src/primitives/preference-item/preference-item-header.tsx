import { PREFERENCE_ITEM_SLOTS } from '@inth/sdk/ui/primitives/preference-item';

import { createPreferenceItemSlot } from './create-preference-item-slot';

/** The row's header, which holds the title and its meta line. */
export const PreferenceItemHeader = createPreferenceItemSlot(
	PREFERENCE_ITEM_SLOTS.header,
	'header'
);
