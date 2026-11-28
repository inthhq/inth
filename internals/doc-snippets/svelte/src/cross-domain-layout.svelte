<!-- #region docs:cross-domain-layout title="+layout.svelte" -->
<script lang="ts">
	// oxlint-disable-next-line import/newline-after-import -- The cross-domain guide shows this code as written. // docs:hide
	import { InthProvider, policyPacks } from '@inth/svelte';
	let { data, children } = $props();

	const refreshIdentityToken = async (): Promise<string | undefined> => {
		const res = await fetch('/api/user');
		return res.ok ? (await res.json()).user?.identityToken : undefined;
	};
</script>

<InthProvider
	contract={policyPacks({ onIdentityTokenExpired: refreshIdentityToken })}
	projectUrl={import.meta.env.VITE_INTH_PROJECT_URL}
	user={data.user}
>
	{@render children()}
</InthProvider>
<!-- #endregion docs:cross-domain-layout -->
