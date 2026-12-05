// #region docs:rn-consent-events title="consent-events.tsx"
import { useConsentEvents } from '@inth/react-native';

import { ads, analytics } from './analytics';

export const ConsentAnalytics = (): null => {
	useConsentEvents({
		onChoiceRecorded: ({ consentAction, confirmed, timeToDecisionMs }) =>
			analytics.track('consent_choice', {
				confirmed,
				consentAction,
				timeToDecisionMs,
			}),
		onPermissionsChanged: ({ previous, snapshot }) => {
			if (previous.marketing && !snapshot.effectivePermissions.marketing) {
				ads.stop();
			}
		},
		onSurfaceShown: ({ surface }) =>
			analytics.track('consent_prompt_shown', { surface }),
	});
	return null;
};
// #endregion docs:rn-consent-events
