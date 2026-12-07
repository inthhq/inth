import { createApp } from 'vue';

/** Stand-ins for the app's own code, so the cross-domain snippet type-checks */
export const app = createApp({});
export const user = { id: 'user_1' };
export const identityToken = 'identity-token';
export const refreshIdentityToken = (): Promise<string> =>
	Promise.resolve('refreshed-identity-token');
