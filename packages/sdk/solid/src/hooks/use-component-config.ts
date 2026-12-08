import type { UIOptions } from '@inth/sdk/ui/theme';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';
import { useReducedMotion } from './use-reduced-motion';
import { useTheme } from './use-theme';

/** The UI options a component's own props can override. */
export type ComponentConfig = Pick<
	UIOptions,
	'noStyle' | 'disableAnimation' | 'scrollLock' | 'trapFocus'
>;

/** {@link ComponentConfig} with every option resolved. */
export type ResolvedComponentConfig = Required<ComponentConfig>;

/**
 * A component's props over the provider's theme settings. When neither
 * sets `disableAnimation`, the visitor's reduced motion setting decides.
 *
 * @param localOverrides - The component's own options, or an accessor of
 * them: `useComponentConfig(() => ({ noStyle: props.noStyle }))`.
 * @returns An accessor of the resolved options.
 */
export const useComponentConfig = function useComponentConfig(
	localOverrides?: MaybeAccessor<ComponentConfig | undefined>
): Accessor<ResolvedComponentConfig> {
	const theme = useTheme();
	const prefersReducedMotion = useReducedMotion();
	return createMemo(() => {
		const local = read(localOverrides);
		const global = theme();
		return {
			disableAnimation:
				local?.disableAnimation ??
				global.disableAnimation ??
				prefersReducedMotion(),
			noStyle: local?.noStyle ?? global.noStyle ?? false,
			scrollLock: local?.scrollLock ?? global.scrollLock ?? false,
			trapFocus: local?.trapFocus ?? global.trapFocus ?? true,
		};
	});
};
