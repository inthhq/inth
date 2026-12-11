// #region docs:csp-nonce title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import type { JSX } from '@solidjs/web';

// Vite's `html.cspNonce` writes the nonce into this meta tag. Read the
// property: browsers blank the attribute.
const nonce =
	document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')
		?.nonce || undefined;

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider
		options={{
			nonce,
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
// #endregion docs:csp-nonce
