// #region docs:cross-domain-root title="src/routes/__root.tsx"
import { Inth } from '@inth/node';
import { readVerifiedState, resolveConsent } from '@inth/tanstack-start/server';

// #hide docs
import { getSessionUser } from './session';
// #endhide docs

const inth = new Inth();
const projectUrl = process.env.VITE_INTH_PROJECT_URL;

// Inside your server loader:
const sessionUser = await getSessionUser();
const tokenResult = sessionUser
	? await inth.users.createIdentityToken({ externalId: sessionUser.id })
	: null;
const identityToken = tokenResult?.error ? undefined : tokenResult?.data.token;

const verifiedState =
	sessionUser && identityToken && projectUrl
		? await readVerifiedState({
				backendURL: projectUrl,
				identityToken,
				property: null,
				subjectId: sessionUser.id,
			}).catch(() => undefined)
		: undefined;

const consentState = await resolveConsent({
	firstPaintInput: verifiedState ? { state: verifiedState } : undefined,
	user: sessionUser ? { externalId: sessionUser.id } : undefined,
});
// #endregion docs:cross-domain-root

export { consentState, identityToken };
