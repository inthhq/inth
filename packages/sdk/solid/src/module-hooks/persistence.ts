import { createPersistence } from '@inth/sdk/modules/persistence';
import type {
	PersistenceHandle,
	PersistenceOptions,
} from '@inth/sdk/modules/persistence';
import { createEffect, createMemo } from 'solid-js';

import { useKernel } from '../context';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/** Options for {@link usePersistence}: the module's, without the kernel. */
export type UsePersistenceOptions = Omit<PersistenceOptions, 'kernel'>;

const sameOptions = (
	previous: UsePersistenceOptions,
	next: UsePersistenceOptions
): boolean =>
	previous.now === next.now &&
	previous.skipHydration === next.skipHydration &&
	previous.storageConfig === next.storageConfig &&
	previous.sync === next.sync;

/**
 * Run the persistence module on the provider's kernel: hydrate records
 * from storage, write them back as they change, and reconcile with what
 * other tabs store.
 *
 * The module is created after the component mounts and disposed with it.
 * Until then, and on the server, the handle's methods do nothing and
 * `hydrate()` and `reconcile()` return `false`.
 *
 * @param options - Storage options, or an accessor of them. A change
 * replaces the module.
 * @returns A handle to hydrate, reconcile or clear the stored records.
 * @throws {Error} When called outside an `InthProvider`.
 */
export const usePersistence = function usePersistence(
	options: MaybeAccessor<UsePersistenceOptions> = {}
): PersistenceHandle {
	const kernel = useKernel();
	// The running module, once the component has mounted.
	const live: { module: PersistenceHandle | null } = { module: null };

	const handle: PersistenceHandle = {
		clear: () => live.module?.clear(),
		dispose: () => {
			live.module?.dispose();
			live.module = null;
		},
		hydrate: () => live.module?.hydrate() ?? false,
		reconcile: () => live.module?.reconcile() ?? false,
	};
	// The memos and effects below are created on the server too, where the
	// effects never run, so the owners after them get the same hydration ids
	// on both sides.

	const config = createMemo(
		(): UsePersistenceOptions => {
			const next = read(options);
			return {
				now: next.now,
				skipHydration: next.skipHydration,
				storageConfig: next.storageConfig,
				sync: next.sync,
			};
		},
		{ equals: sameOptions }
	);
	createEffect(config, (next) => {
		const created = createPersistence({ ...next, kernel });
		live.module = created;
		return () => {
			if (live.module === created) {
				created.dispose();
				live.module = null;
			}
		};
	});

	return handle;
};

export type { PersistenceHandle, PersistenceOptions };
