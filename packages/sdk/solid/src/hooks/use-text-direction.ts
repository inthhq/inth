import { getTextDirection, setupTextDirection } from '@inth/sdk/ui/utils';
import { createEffect, createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/**
 * The text direction of a language, applied to the page for as long as
 * the calling owner lives.
 *
 * @param language - A language tag, or an accessor of one.
 * @returns An accessor of `'rtl'` for a right-to-left language, else
 * `'ltr'`.
 */
export const useTextDirection = function useTextDirection(
	language?: MaybeAccessor<string | undefined>
): Accessor<'ltr' | 'rtl'> {
	createEffect(
		() => read(language),
		(current) => setupTextDirection(current)
	);
	return createMemo(() => getTextDirection(read(language)));
};
