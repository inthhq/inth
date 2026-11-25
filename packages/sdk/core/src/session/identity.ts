/**
 * The account an identity token speaks for (§3.4 rule 7, §3.7 rule 3).
 * The server derives account authority from the verified token's claims
 * (api.md §4.3 step 7), so a refreshed token for the same person names the
 * same account. The SDK reads the claims without verifying them (the
 * server verifies) and never stores the token.
 */

import { sha256Hex, utf8Decode } from '@inth/policy-packs/digest';

const claimsOf = function claimsOf(
	token: string
): Record<string, unknown> | null {
	const parts = token.split('.');
	const [, payload] = parts;
	if (parts.length !== 3 || payload === undefined || payload.length === 0) {
		return null;
	}
	try {
		const base64 = payload.replace(/-/gu, '+').replace(/_/gu, '/');
		const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
		const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
		const value = JSON.parse(utf8Decode(bytes)) as unknown;
		return typeof value === 'object' && value !== null
			? (value as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
};

/**
 * A JWT's `iss` and `sub` as a tagged JSON tuple, so no claim value can
 * shift the boundary between them; an opaque token gets its own tag.
 */
export const accountClaim = function accountClaim(token: string): string {
	const claims = claimsOf(token);
	if (claims === null || typeof claims.sub !== 'string') {
		return JSON.stringify(['token', token]);
	}
	return JSON.stringify([
		'jwt',
		typeof claims.iss === 'string' ? claims.iss : null,
		claims.sub,
	]);
};

/** The account acts are built and sent for: a hash of the token's subject claim. */
export const accountOf = (identityToken: string | null): string | null =>
	identityToken === null
		? null
		: `account:${sha256Hex(accountClaim(identityToken)).slice(0, 32)}`;
