import type { Translations } from '@inth/sdk/engine';
import { resolveIABCopy } from '@inth/sdk/surface-state';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext } from '../../context';

/**
 * The IAB copy for the active language, each key the bundle leaves out
 * filled from English.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useIABTranslations =
	function useIABTranslations(): Accessor<ResolvedIABCopy> {
		const context = useConsentContext();
		return createMemo(() =>
			resolveIABCopy(
				context.displayData()?.translations?.translations as
					| Partial<Translations>
					| undefined
			)
		);
	};
