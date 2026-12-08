// #region docs:custom-iab title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import { IABConsentBanner } from '@inth/solid/iab';
import type { JSX } from '@solidjs/web';

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider
		options={{
			// Turns IAB TCF on. The CMP ID and vendor list come from your policy.
			iab: {},
			projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
		}}
	>
		{props.children}
		{/* Shows under opt-in and opt-out policies. */}
		<ConsentBanner />
		{/* Shows under IAB TCF policies. */}
		<IABConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:custom-iab
