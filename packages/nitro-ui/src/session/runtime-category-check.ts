/**
 * The undeclared-category check of each contract-2 session.
 *
 * `createNativeConsentSession` installs one per session; `useHas` runs it for
 * the category it reads, as `warnUndeclaredRuntimeCategories` runs on the web.
 */

import type { AllConsentNames } from '../protocol/consent-vocabulary.model';
import type { ConsentSession } from './types';

const checks = new WeakMap<
	ConsentSession,
	(category: AllConsentNames) => void
>();

/**
 * Install `check` for `session`.
 *
 * @returns A function that removes it.
 */
export const setRuntimeCategoryCheck = function setRuntimeCategoryCheck(
	session: ConsentSession,
	check: (category: AllConsentNames) => void
): () => void {
	checks.set(session, check);
	return () => {
		checks.delete(session);
	};
};

/**
 * Warn once, outside production, when app code reads a category the session's
 * category-only policy does not offer because nothing declared it.
 *
 * @param session - The session read.
 * @param category - The category read.
 */
export const noteRuntimeCategory = function noteRuntimeCategory(
	session: ConsentSession,
	category: AllConsentNames
): void {
	checks.get(session)?.(category);
};
