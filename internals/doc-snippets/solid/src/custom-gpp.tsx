// #region docs:custom-gpp title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import type { JSX } from '@solidjs/web';

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider
		options={{
			// Loads the GPP code and installs `__gpp` once the provider mounts.
			gpp: true,
			projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
		}}
	>
		{props.children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:custom-gpp
