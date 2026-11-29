/**
 * The vendor list an older version stored under `<key>-vendors`, in a cookie
 * and in localStorage: the vendors a visitor switched off. A policies session
 * reads it and keeps those refusals, and never writes it. "Accept all" and
 * "Reject all" forgot the list on the older path; this removes it then.
 *
 * @internal
 */
import type { StorageConfig } from './cookie';
import { deleteCookieInEveryScope } from './cookie';
import { localStorageOf } from './local-storage.store';
import { resolveStorageKeys, storageKeyFamilies } from './storage-keys';

/**
 * Removes every stored copy of the vendor list: the configured key and each
 * older key family, in localStorage and in the cookie at every scope.
 *
 * @internal
 */
export const removeStoredVendorChoice = function removeStoredVendorChoice(
	config: StorageConfig | undefined
): void {
	if (typeof document === 'undefined') {
		return;
	}
	for (const family of storageKeyFamilies(resolveStorageKeys(config))) {
		try {
			localStorageOf()?.removeItem(family.vendors);
		} catch {
			// Blocked storage holds nothing to remove.
		}
		deleteCookieInEveryScope(family.vendors, config);
	}
};
