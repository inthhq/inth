/**
 * Pure runtime-option helpers shared by the policies session runtime and the
 * legacy kernel constructor.
 */

import type { KernelUser, ResolvedVendor } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import { extractConsentNamesFromCondition } from '../libs/has';
import type { User } from '../options/user-options.model';
import type { ConsentRuntimeOptions } from './consent-runtime.model';

/**
 * Normalizes the two accepted subject shapes into the kernel's `KernelUser`.
 *
 * v2 callers pass `{ id, identityProvider }`; v3 callers pass
 * `{ externalId, identityProvider }`.
 *
 * @returns The kernel-shaped user, or `undefined` when none was supplied.
 */
export const normalizeKernelUser = function normalizeKernelUser(
	user: User | KernelUser | undefined
): KernelUser | undefined {
	if (!user) {
		return undefined;
	}
	if ('externalId' in user) {
		return user;
	}
	const legacy = user as User;
	return {
		externalId: legacy.id,
		identityProvider: legacy.identityProvider,
	};
};

/**
 * Categories a site declares through what it runs: its gated scripts, its
 * network blocker rules and its declared vendors.
 *
 * @param options - The scripts and network blocker the page declares.
 * @param vendors - Vendors the page declares, from code or a prefetch.
 * @returns Every category those declarations name, possibly repeated.
 */
export const inferConsentCategories = function inferConsentCategories(
	options: Pick<ConsentRuntimeOptions, 'networkBlocker' | 'scripts'>,
	vendors: readonly Pick<ResolvedVendor, 'category'>[] = []
): AllConsentNames[] {
	return [
		...(options.scripts ?? []),
		...(options.networkBlocker ? (options.networkBlocker.rules ?? []) : []),
		...vendors,
	].flatMap((declaration) => {
		const target =
			'purpose' in declaration && declaration.purpose !== undefined
				? declaration.purpose
				: declaration.category;
		const categories = extractConsentNamesFromCondition(target);
		if (
			'consentCategories' in declaration &&
			declaration.consentCategories !== undefined
		) {
			return [...categories, ...declaration.consentCategories];
		}
		return categories;
	});
};
