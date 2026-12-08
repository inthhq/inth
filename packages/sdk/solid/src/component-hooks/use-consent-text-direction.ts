import { getTextDirection } from '@inth/sdk/ui/utils';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useTranslationLanguage } from '../hooks/use-translation-language';

/**
 * The text direction of the language Inth shows consent copy in, for a
 * custom banner or preference center.
 *
 * Inth can pick the copy's language from the visitor's browser, so an
 * Arabic or Hebrew visitor can read right-to-left copy on a left-to-right
 * page. The stock banner and dialog set `dir` on their root from this
 * language. Set it on yours the same way.
 *
 * @returns An accessor of `'rtl'` for a right-to-left language, otherwise
 * `'ltr'`.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const dir = useConsentTextDirection();
 * <section dir={dir()}>{props.children}</section>;
 * ```
 */
export const useConsentTextDirection =
	function useConsentTextDirection(): Accessor<'ltr' | 'rtl'> {
		const language = useTranslationLanguage();
		return createMemo(() => getTextDirection(language()));
	};
