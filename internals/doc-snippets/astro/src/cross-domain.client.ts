/* oxlint-disable func-names, unicorn/no-anonymous-default-export -- The cross-domain guide shows this code as written. */
// #region docs:cross-domain-client title="src/inth.client.ts"
import { policyPacks } from '@inth/astro';
import type { InthClientOptionsExtension } from '@inth/astro';

const fetchUser = async () => {
	const res = await fetch('/api/user');
	return res.ok ? await res.json() : null;
};

export default async function (): Promise<InthClientOptionsExtension> {
	const data = await fetchUser();
	return {
		contract: policyPacks({
			onIdentityTokenExpired: async () =>
				(await fetchUser())?.user?.identityToken,
		}),
		user: data?.user ?? undefined,
	};
}
// #endregion docs:cross-domain-client
