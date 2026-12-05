// #region docs:cross-domain-config title="app.config.ts"
import { policies, provideInth } from '@inth/angular';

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
			contract: policies({
				onIdentityTokenExpired: () => refreshIdentityToken(),
			}),
			projectUrl: 'https://your-project.inth.app',
			user: { externalId: user.id, identityToken },
		}),
	],
};
// #endregion docs:cross-domain-config
