import type { Translations } from '@inth/sdk/engine';
import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext } from '../context';

/**
 * The full translation set for custom consent UI: the active bundle merged
 * over the default wording, so every key has a value before a bundle loads.
 *
 * @returns An accessor of the translations.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const translations = useTranslations();
 * <button>{translations().common.acceptAll}</button>;
 * ```
 */
export const useTranslations =
	function useTranslations(): Accessor<Translations> {
		const context = useConsentContext();
		return createMemo(
			() =>
				resolveSurfaceTranslations({
					translations: context.snapshot().translations,
				}) as Translations
		);
	};
