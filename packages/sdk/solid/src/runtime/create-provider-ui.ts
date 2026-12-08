import { applyExperimentTheme } from '@inth/sdk/engine';
import { mergePolicyAppearanceTheme } from '@inth/sdk/ui/theme';
import type { PolicyAppearance } from '@inth/sdk/ui/theme';
import { applyThemeSlots } from '@inth/sdk/ui/utils';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import type { ThemeContextValue } from '../context/theme-context';
import type { UIConfigValue } from '../use-ui-config';
import type { SolidConsentContext } from './solid-consent-context.model';

/** What `InthProvider` hands `ThemeProvider`. */
export interface ProviderUI {
	/** The theme settings, for `useTheme`. */
	theme: Accessor<ThemeContextValue>;
	/** The UI config, for `useUIConfig`. */
	config: Accessor<UIConfigValue>;
}

/**
 * The theme settings and UI config of a provider, from its current
 * options. The theme carries the assigned experiment arm and the policy's
 * appearance. `components` carries `theme.slots` under the host's own
 * attributes, which win where both set the same one.
 *
 * @internal
 */
export const createProviderUI = function createProviderUI(
	context: SolidConsentContext
): ProviderUI {
	// Its own memo, so a snapshot that keeps the assignment does not
	// rebuild the theme.
	const assignment = createMemo(() => context.snapshot().experiment);
	const userTheme = createMemo(() =>
		applyExperimentTheme(
			context.config().theme,
			context.experimentDefinition,
			assignment()
		)
	);
	const policyAppearance = createMemo<PolicyAppearance | undefined>(
		() =>
			context.sessionSurface()?.appearance ??
			(context.snapshot().policy?.appearance as PolicyAppearance | undefined)
	);
	const effectiveTheme = createMemo(() =>
		mergePolicyAppearanceTheme(userTheme(), policyAppearance())
	);
	const slots = createMemo(() => userTheme()?.slots);
	const theme = createMemo<ThemeContextValue>(() => {
		const options = context.config();
		return {
			colorScheme: options.colorScheme,
			disableAnimation: options.disableAnimation,
			noStyle: options.noStyle,
			scrollLock: options.scrollLock,
			theme: effectiveTheme(),
			trapFocus: options.trapFocus,
		};
	});
	const config = createMemo<UIConfigValue>(() => {
		const options = context.config();
		return {
			components: applyThemeSlots(slots(), options.components, 'class'),
			experiment: context.experimentDefinition,
			legalLinks: options.legalLinks,
			nonce: options.nonce,
			presentation: options.presentation,
			theme: options.theme,
		};
	});
	return { config, theme };
};
