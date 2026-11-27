/* oxlint-disable func-style, react/function-component-definition -- The cross-domain guide shows this code as written. */
// #region docs:cross-domain-app title="App.tsx"
import { InthProvider, policyPacks } from '@inth/react';

async function refreshIdentityToken(): Promise<string | undefined> {
	const res = await fetch('/api/user');
	if (!res.ok) {
		return undefined;
	}
	const data = await res.json();
	return data.user?.identityToken;
}

// @ts-expect-error The guide leaves the props untyped // docs:hide
export function App({ user, children }) {
	return (
		<InthProvider
			options={{
				contract: policyPacks({
					onIdentityTokenExpired: refreshIdentityToken,
				}),
				projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
				user: user
					? { externalId: user.externalId, identityToken: user.identityToken }
					: undefined,
			}}
		>
			{children}
		</InthProvider>
	);
}
// #endregion docs:cross-domain-app
