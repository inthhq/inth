'use client';

import { isTriggerVisible } from '@inth/sdk/ui/utils/trigger-utils';
import type { ReactNode } from 'react';

import { useHasConsentPreferences, usePromptRequirement } from '~/hooks';

import { TriggerRoot } from './atoms/trigger-root';
import { TriggerToolbar } from './atoms/trigger-toolbar';
import type {
	ConsentBannerTriggerToolbarAction,
	ConsentBannerTriggerToolbarPreferences,
	ConsentBannerTriggerToolbarProps,
} from './panel-trigger.model';

const EMPTY_ACTIONS: readonly ConsentBannerTriggerToolbarAction[] = [];
const DEFAULT_PREFERENCES: ConsentBannerTriggerToolbarPreferences = {};

/**
 * A draggable toolbar for app-owned controls such as a theme toggle or
 * support chat, plus one built-in action for opening consent preferences.
 *
 * The toolbar itself does not depend on the consent policy: app-owned
 * actions always render. `showWhen` governs only the built-in preferences
 * action, so `after-consent` hides that one item while a choice or notice is
 * owed and the rest of the toolbar stays put. The toolbar renders nothing
 * only when it has no visible item.
 *
 * @example
 * ```tsx
 * <ConsentBannerTriggerToolbar
 *   actions={[
 *     {
 *       id: 'theme',
 *       label: 'Switch to dark theme',
 *       icon: <MoonIcon />,
 *       pressed: isDark,
 *       onSelect: toggleTheme,
 *     },
 *   ]}
 * />
 * ```
 *
 * @returns The toolbar portal, or `null` while hidden or server-rendered.
 */
export const ConsentBannerTriggerToolbar = ({
	actions = EMPTY_ACTIONS,
	preferences = DEFAULT_PREFERENCES,
	orientation = 'horizontal',
	defaultPosition = 'bottom-right',
	persistPosition = true,
	showWhen = 'always',
	size = 'md',
	className,
	style,
	noStyle = false,
	onPositionChange,
}: ConsentBannerTriggerToolbarProps): ReactNode => {
	const promptRequirement = usePromptRequirement();
	const hasConsentUI = useHasConsentPreferences();
	// The toolbar holds app-owned actions too, so it stays while the dialog
	// is open; only the built-in item follows the trigger rule.
	const showPreferences = isTriggerVisible({
		dialogOpen: false,
		hasConsentPreferences: hasConsentUI,
		promptOwed: promptRequirement.kind !== 'none',
		showWhen,
	});
	const visible = actions.length > 0 || showPreferences;

	return (
		<TriggerRoot
			defaultPosition={defaultPosition}
			onPositionChange={onPositionChange}
			persistPosition={persistPosition}
			visible={visible}
		>
			<TriggerToolbar
				actions={actions}
				className={className}
				noStyle={noStyle}
				orientation={orientation}
				preferences={preferences}
				showPreferences={showPreferences}
				size={size}
				style={style}
			/>
		</TriggerRoot>
	);
};

ConsentBannerTriggerToolbar.displayName = 'ConsentBannerTriggerToolbar';
