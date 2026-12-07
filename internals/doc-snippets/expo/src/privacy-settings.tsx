// #region docs:rn-privacy-choices-link title="privacy-settings.tsx"
import {
	ConsentPreferences,
	OptOutConfirmation,
	PrivacyChoicesLink,
} from '@inth/react-native';
import { useState } from 'react';

export const PrivacySettings = () => {
	const [preferencesOpen, setPreferencesOpen] = useState(false);
	return (
		<>
			<PrivacyChoicesLink onPress={() => setPreferencesOpen(true)} />
			<OptOutConfirmation onOpenPreferences={() => setPreferencesOpen(true)} />
			<ConsentPreferences
				onRequestClose={() => setPreferencesOpen(false)}
				open={preferencesOpen}
			/>
		</>
	);
};
// #endregion docs:rn-privacy-choices-link
