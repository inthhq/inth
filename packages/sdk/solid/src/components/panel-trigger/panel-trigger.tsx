import type { JSX } from '@solidjs/web';
import { children, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useDevToolsLauncherAvailable } from '../../use-dev-tools-launcher';
import type {
	ConsentBannerTriggerProps,
	ConsentBannerTriggerToolbarAction,
} from './panel-trigger.model';
import { TriggerButton } from './trigger-button';
import { TriggerIcon } from './trigger-icon';
import { TriggerRoot } from './trigger-root';
import { TriggerText } from './trigger-text';
import { TriggerToolbar } from './trigger-toolbar';

const EMPTY_ACTIONS: readonly ConsentBannerTriggerToolbarAction[] = [];

const ConsentBannerTriggerComponent = (
	props: ConsentBannerTriggerProps
): JSX.Element => {
	// With DevTools mounted, become a two-item toolbar that carries the
	// DevTools launcher, so one control occupies the corner.
	const hostsDevTools = useDevToolsLauncherAvailable();
	// Resolved once: the button and the toolbar draw the same icon.
	const icon = children(() => props.icon);

	return (
		<TriggerRoot
			defaultPosition={props.defaultPosition}
			persistPosition={props.persistPosition}
			showWhen={props.showWhen}
			onClick={() => props.onClick?.()}
			onPositionChange={(position) => props.onPositionChange?.(position)}
		>
			<Show
				when={hostsDevTools()}
				fallback={
					<TriggerButton
						size={props.size}
						class={props.class}
						noStyle={props.noStyle}
					>
						<TriggerIcon
							icon={icon()}
							noStyle={props.noStyle}
						/>
					</TriggerButton>
				}
			>
				<TriggerToolbar
					actions={EMPTY_ACTIONS}
					noStyle={props.noStyle}
					preferences={{ class: props.class, icon: icon() }}
					size={props.size}
				/>
			</Show>
		</TriggerRoot>
	);
};

/** `ConsentBannerTrigger` with its parts attached. */
export interface ConsentBannerTriggerCompound extends Component<ConsentBannerTriggerProps> {
	/** Holds the corner, drag and visibility, and renders into `document.body`. */
	Root: typeof TriggerRoot;
	/** The button a press or drag lands on. */
	Button: typeof TriggerButton;
	/** The choicemark, another named icon or a custom one. */
	Icon: typeof TriggerIcon;
	/** A text label inside the button. */
	Text: typeof TriggerText;
}

/**
 * The floating button that reopens the preference dialog. The visitor can
 * drag it to any corner of the viewport, and that corner is remembered.
 * While DevTools is mounted it becomes a toolbar that also carries the
 * DevTools launcher.
 *
 * Use it as one component, or compose its parts.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentBannerTrigger icon="fingerprint" defaultPosition="top-right" />
 * ```
 * @example
 * ```tsx
 * <ConsentBannerTrigger.Root>
 *   <ConsentBannerTrigger.Button>
 *     <ConsentBannerTrigger.Icon />
 *     <ConsentBannerTrigger.Text>Privacy</ConsentBannerTrigger.Text>
 *   </ConsentBannerTrigger.Button>
 * </ConsentBannerTrigger.Root>
 * ```
 */
export const ConsentBannerTrigger: ConsentBannerTriggerCompound = Object.assign(
	ConsentBannerTriggerComponent,
	{
		Button: TriggerButton,
		Icon: TriggerIcon,
		Root: TriggerRoot,
		Text: TriggerText,
	}
);
