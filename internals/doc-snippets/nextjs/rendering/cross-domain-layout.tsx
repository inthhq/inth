/* oxlint-disable no-nested-ternary, react/function-component-definition -- The cross-domain guide shows this code as written. */
// #region docs:cross-domain-layout title="app/layout.tsx"
import { InthProvider } from '@inth/nextjs';
import { readVerifiedState, resolveConsent } from '@inth/nextjs/server';
import { Inth } from '@inth/node';

// #hide docs
import { getSessionUser } from '../lib/session';
// #endhide docs

const inth = new Inth();
const projectUrl = process.env.NEXT_PUBLIC_INTH_PROJECT_URL;

// @ts-expect-error The guide leaves the props untyped // docs:hide
export default async function RootLayout({ children }) {
	const sessionUser = await getSessionUser();
	const tokenResult = sessionUser
		? await inth.users.createIdentityToken({ externalId: sessionUser.id })
		: null;
	const identityToken = tokenResult?.error
		? undefined
		: tokenResult?.data.token;

	const verifiedState =
		sessionUser && identityToken && projectUrl
			? await readVerifiedState({
					backendURL: projectUrl,
					identityToken,
					property: null,
					subjectId: sessionUser.id,
				}).catch(() => undefined)
			: undefined;

	const state = await resolveConsent({
		firstPaintInput: verifiedState ? { state: verifiedState } : undefined,
		user: sessionUser ? { externalId: sessionUser.id } : undefined,
	});

	return (
		<html lang="en">
			<body>
				<InthProvider
					state={state}
					options={{
						user: sessionUser
							? {
									externalId: sessionUser.id,
									identityToken,
								}
							: undefined,
					}}
				>
					{children}
				</InthProvider>
			</body>
		</html>
	);
}
// #endregion docs:cross-domain-layout
