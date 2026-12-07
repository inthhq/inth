/**
 * Categories the app's code registered at runtime, such as a vendor
 * integration's, for the contract-2 session in this process.
 *
 * The native core keeps its own set; this one reaches the JavaScript session,
 * which the integrations cannot see. `necessary` is never kept: it is always
 * offered.
 */

import type { AllConsentNames } from '../protocol/consent-vocabulary.model';

const registered = new Set<AllConsentNames>();
const listeners = new Set<() => void>();

/** Add `categories` and tell the listeners when one is new. */
export const noteRegisteredConsentCategories =
	function noteRegisteredConsentCategories(
		categories: readonly AllConsentNames[]
	): void {
		const before = registered.size;
		for (const category of categories) {
			if (category !== 'necessary') {
				registered.add(category);
			}
		}
		if (registered.size === before) {
			return;
		}
		for (const listener of [...listeners]) {
			listener();
		}
	};

/** The categories registered so far, in registration order. */
export const registeredConsentCategories =
	function registeredConsentCategories(): readonly AllConsentNames[] {
		return [...registered];
	};

/**
 * Listen for newly registered categories.
 *
 * @returns A function that stops listening.
 */
export const onRegisteredConsentCategories =
	function onRegisteredConsentCategories(listener: () => void): () => void {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	};

/** Forget every registration. For tests. */
export const resetRegisteredConsentCategories =
	function resetRegisteredConsentCategories(): void {
		registered.clear();
	};
