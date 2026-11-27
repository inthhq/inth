// #region docs:cross-domain-config title="app.config.ts"
import { policyPacks, provideInth } from '@inth/angular';

// #hide docs
import {
	identityToken,
	refreshIdentityToken,
	user,
} from './cross-domain-stand-ins';
// #endhide docs

export const appConfig = {
	providers: [
		provideInth({
			contract: policyPacks({
				onIdentityTokenExpired: () => refreshIdentityToken(),
			}),
			projectUrl: 'https://your-project.inth.app',
			user: { externalId: user.id, identityToken },
		}),
	],
};
// #endregion docs:cross-domain-config
