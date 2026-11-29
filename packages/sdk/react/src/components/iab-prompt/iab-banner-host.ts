'use client';

import type { ConsentKernel } from '@inth/sdk/engine';
import { useEffect, useSyncExternalStore } from 'react';

const counts = new WeakMap<ConsentKernel, number>();
const listeners = new WeakMap<ConsentKernel, Set<() => void>>();

const notify = (kernel: ConsentKernel) => {
	const set = listeners.get(kernel);
	if (!set) {
		return;
	}
	for (const listener of set) {
		listener();
	}
};

/**
 * Registers the mounted folding `IABConsentBanner` for this kernel so a
 * co-mounted legacy `IABConsentDialog` yields reopened settings (`activeUI === 'dialog'`)
 * to the banner instead of opening a second modal on top of it.
 */
export const useRegisterIABBannerHost = (kernel: ConsentKernel | null) => {
	useEffect(() => {
		if (!kernel) {
			return;
		}
		counts.set(kernel, (counts.get(kernel) ?? 0) + 1);
		notify(kernel);
		return () => {
			const next = Math.max(0, (counts.get(kernel) ?? 1) - 1);
			if (next === 0) {
				counts.delete(kernel);
			} else {
				counts.set(kernel, next);
			}
			notify(kernel);
		};
	}, [kernel]);
};

export const useHasIABBannerHost = (kernel: ConsentKernel | null): boolean =>
	useSyncExternalStore(
		(onStoreChange) => {
			if (!kernel) {
				return () => undefined;
			}
			let set = listeners.get(kernel);
			if (!set) {
				set = new Set();
				listeners.set(kernel, set);
			}
			set.add(onStoreChange);
			return () => {
				set.delete(onStoreChange);
			};
		},
		() => (kernel ? (counts.get(kernel) ?? 0) > 0 : false),
		() => false
	);
