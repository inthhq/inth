import { isTriggerVisible } from '@inth/sdk/ui/utils/trigger-utils';
import type { Component } from 'solid-js';

import { useHasConsentPreferences, usePromptRequirement } from '../../hooks';
import type {
	ConsentBannerTriggerToolbarAction,
	ConsentBannerTriggerToolbarPreferences,
	ConsentBannerTriggerToolbarProps,
} from './panel-trigger.model';
import { TriggerRoot } from './trigger-root';
import { TriggerToolbar } from './trigger-toolbar';

const EMPTY_ACTIONS: readonly ConsentBannerTriggerToolbarAction[] = [];
const DEFAULT_PREFERENCES: ConsentBannerTriggerToolbarPreferences = {};

/**
 * A draggable toolbar for app-owned controls such as a theme toggle or
 * support chat, plus one built-in action that opens consent preferences.
 *
 * App-owned actions always render. `showWhen` governs only the built-in
 * preferences action, so `after-consent` hides that one item while a
 * choice or notice is owed and the rest of the toolbar stays put. The
 * toolbar renders nothing only when it has no visible item.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentBannerTriggerToolbar
 *   actions={[
 *     {
 *       id: 'theme',
 *       label: 'Switch to dark theme',
 *       icon: <MoonIcon />,
 *       pressed: isDark(),
 *       onSelect: toggleTheme,
 *     },
 *   ]}
 * />
 * ```
 */
export const ConsentBannerTriggerToolbar: Component<
	ConsentBannerTriggerToolbarProps
> = (props) => {
	const promptRequirement = usePromptRequirement();
	const hasConsentUI = useHasConsentPreferences();
	const actions = () => props.actions ?? EMPTY_ACTIONS;
	// The toolbar holds app-owned actions too, so it stays while the dialog
	// is open; only the built-in item follows the trigger rule.
	const showPreferences = () =>
		isTriggerVisible({
			dialogOpen: false,
			hasConsentPreferences: hasConsentUI(),
			promptOwed: promptRequirement().kind !== 'none',
			showWhen: props.showWhen ?? 'always',
		});

	return (
		<TriggerRoot
			defaultPosition={props.defaultPosition}
			onPositionChange={(position) => props.onPositionChange?.(position)}
			persistPosition={props.persistPosition}
			visible={actions().length > 0 || showPreferences()}
		>
			<TriggerToolbar
				actions={actions()}
				class={props.class}
				noStyle={props.noStyle ?? false}
				orientation={props.orientation}
				preferences={props.preferences ?? DEFAULT_PREFERENCES}
				showPreferences={showPreferences()}
				size={props.size}
				style={props.style}
			/>
		</TriggerRoot>
	);
};
