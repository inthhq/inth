// #region docs:cross-domain-main title="main.ts"
import { inth, policyPacks } from '@inth/vue';

// #hide docs
import {
	app,
	identityToken,
	refreshIdentityToken,
	user,
} from './cross-domain-stand-ins';
// #endhide docs

app.use(inth, {
	contract: policyPacks({
		onIdentityTokenExpired: () => refreshIdentityToken(),
	}),
	projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
	user: { externalId: user.id, identityToken },
});
// #endregion docs:cross-domain-main
