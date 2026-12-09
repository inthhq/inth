import type { PolicyRight } from '@inth/sdk/schema/types';
import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
import { followDevToolsDock } from '@inth/sdk/ui/utils/devtools-launcher';
import type { DevToolsDock } from '@inth/sdk/ui/utils/devtools-launcher';
import {
	nextToolbarItem,
	toolbarOrder,
} from '@inth/sdk/ui/utils/trigger-utils';
import type { JSX } from '@solidjs/web';
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
} from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentLabels } from '../../component-hooks/use-consent-labels';
import { useTriggerLabels } from '../../component-hooks/use-trigger-labels';
import { useSessionSurface } from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { useDevToolsLauncher } from '../../use-dev-tools-launcher';
import { mergeSlotStyle } from '../../utils/merge-slot-props';
import type { SlotStyleInput } from '../../utils/merge-slot-props';
import type {
	ConsentBannerTriggerToolbarAction,
	ConsentBannerTriggerToolbarPreferences,
	CornerPosition,
	TriggerIcon,
	TriggerOrientation,
	TriggerSize,
} from './panel-trigger.model';
import { CORNER_CLASSES, SIZE_CLASSES } from './trigger-button';
import { useTriggerContext } from './trigger-context';
import { TriggerGlyph } from './trigger-icon';

/** The right the built-in action stands for; opt-out wins when the rule carries it. */
export type ToolbarPreferencesRight = Extract<
	PolicyRight,
	'opt-out' | 'preferences'
>;

interface ToolbarItem {
	kind: 'preferences' | 'custom' | 'devtools';
	focusId: string;
	id: string;
	label: string;
	/** Unset for the DevTools item, which draws its own icon. */
	icon?: TriggerIcon;
	class?: JSX.ClassValue;
	style?: SlotStyleInput;
	disabled?: boolean;
	pressed?: boolean;
	onSelect?: () => void;
	right?: ToolbarPreferencesRight;
}

/**
 * The code icon of the DevTools item a trigger shows while DevTools is
 * mounted. It is decorative; the item carries the accessible name.
 */
const DevToolsIcon: Component = () => (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
		// Solid's types leave out `focusable`, which keeps old Edge from
		// putting the icon in the Tab order.
		ref={(node) => node.setAttribute('focusable', 'false')}
	>
		<path d="m18 16 4-4-4-4" />
		<path d="m6 8-4 4 4 4" />
		<path d="m14.5 4-5 16" />
	</svg>
);

const orderItemsForCorner = function orderItemsForCorner(
	items: readonly ToolbarItem[],
	orientation: TriggerOrientation,
	corner: CornerPosition
): readonly ToolbarItem[] {
	const byKind = {
		devtools: items.find((item) => item.kind === 'devtools'),
		preferences: items.find((item) => item.kind === 'preferences'),
	};
	if (!(byKind.preferences || byKind.devtools)) {
		return items;
	}
	const [first, last] = toolbarOrder(corner, orientation).map(
		(kind) => byKind[kind]
	);
	return [
		...(first ? [first] : []),
		...items.filter((item) => item.kind === 'custom'),
		...(last ? [last] : []),
	];
};

/** Props for {@link TriggerToolbar}. */
export interface TriggerToolbarProps {
	/** App-owned actions shown beside the preferences action. */
	actions: readonly ConsentBannerTriggerToolbarAction[];
	/** Customization of the built-in preferences action. */
	preferences: ConsentBannerTriggerToolbarPreferences;
	/**
	 * The size of each item.
	 *
	 * @defaultValue 'md'
	 */
	size?: TriggerSize;
	/**
	 * The direction the items are laid out in.
	 *
	 * @defaultValue 'horizontal'
	 */
	orientation?: TriggerOrientation;
	/**
	 * Whether the built-in preferences action shows. App-owned actions show
	 * either way.
	 *
	 * @defaultValue true
	 */
	showPreferences?: boolean;
	/** A class for the toolbar. */
	class?: JSX.ClassValue;
	/** Inline styles for the toolbar. */
	style?: SlotStyleInput;
	/**
	 * Drop the stock classes.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
}

interface ToolbarButtonProps {
	item: ToolbarItem;
	size: TriggerSize;
	noStyle: boolean;
	rights: string;
	expanded: boolean | undefined;
	tabStop: boolean;
	onSelect: (event: MouseEvent, item: ToolbarItem) => void;
	onFocus: (focusId: string) => void;
	register: (focusId: string, element: HTMLButtonElement | undefined) => void;
}

/** One item of the toolbar. */
const ToolbarButton: Component<ToolbarButtonProps> = (props) => {
	const slot = useSlotProps(
		() => 'trigger.toolbarItem',
		() => ({
			baseClass: [styles.toolbarItem, SIZE_CLASSES[props.size]],
			class: props.item.class,
			noStyle: props.noStyle,
			style: props.item.style,
		})
	);
	const iconSlot = useSlotProps(
		() => 'trigger.toolbarIcon',
		() => ({ baseClass: styles.toolbarIcon, noStyle: props.noStyle })
	);
	// The row is keyed by `focusId`, so it keeps this id for its whole life.
	let focusId: string | undefined;
	onCleanup(() => {
		if (focusId !== undefined) {
			props.register(focusId, undefined);
		}
	});
	const ariaBoolean = (value: boolean | undefined) =>
		value === undefined ? undefined : (`${value}` as const);

	return (
		<button
			{...slot()}
			ref={(node) => {
				({ focusId } = props.item);
				props.register(focusId, node);
			}}
			aria-label={props.item.label}
			aria-expanded={
				props.item.kind === 'devtools' ? ariaBoolean(props.expanded) : undefined
			}
			aria-pressed={
				props.item.kind === 'custom'
					? ariaBoolean(props.item.pressed)
					: undefined
			}
			data-inth-rights={
				props.item.kind === 'preferences' ? props.rights : undefined
			}
			data-inth-trigger-action={props.item.kind}
			data-inth-trigger-item={props.item.id}
			data-right={props.item.right}
			data-testid={
				props.item.kind === 'preferences' ? 'consent-dialog-trigger' : undefined
			}
			disabled={props.item.disabled}
			onClick={(event) => props.onSelect(event, props.item)}
			onFocus={() => props.onFocus(props.item.focusId)}
			tabindex={props.tabStop ? 0 : -1}
			type="button"
		>
			<span
				{...iconSlot()}
				aria-hidden="true"
			>
				{props.item.kind === 'devtools' ? (
					<DevToolsIcon />
				) : (
					<TriggerGlyph icon={props.item.icon} />
				)}
			</span>
		</button>
	);
};

/**
 * A draggable group of app-owned actions and one built-in preferences
 * action, with a roving tab stop: the arrow keys along its orientation,
 * Home and End move focus between its items. While DevTools is mounted it
 * also carries the DevTools launcher.
 *
 * It needs a `ConsentBannerTrigger.Root` above it.
 */
export const TriggerToolbar: Component<TriggerToolbarProps> = (props) => {
	const theme = useTheme();
	const triggerLabels = useTriggerLabels();
	const consentLabels = useConsentLabels();
	const surface = useSessionSurface();
	const trigger = useTriggerContext();
	const devTools = useDevToolsLauncher();
	const orientation = () => props.orientation ?? 'horizontal';
	const noStyle = () => Boolean(props.noStyle || theme().noStyle);
	// Opt-out wins when the active rule carries it.
	const right = (): ToolbarPreferencesRight =>
		(surface()?.rightEntries.length ?? 0) > 0 ? 'opt-out' : 'preferences';

	const items = createMemo<readonly ToolbarItem[]>(() => {
		const list: ToolbarItem[] = props.actions.map((action) => ({
			class: action.class,
			disabled: action.disabled,
			focusId: `custom:${action.id}`,
			icon: action.icon,
			id: action.id,
			kind: 'custom',
			label: action.label,
			onSelect: action.onSelect,
			pressed: action.pressed,
			style: action.style,
		}));
		if (devTools.instance()) {
			list.push({
				focusId: 'devtools',
				id: 'devtools',
				kind: 'devtools',
				label: triggerLabels().devToolsLabel,
			});
		}
		if (props.showPreferences ?? true) {
			list.push({
				class: props.preferences.class,
				focusId: 'preferences',
				icon: props.preferences.icon ?? 'privacy-choices',
				id: 'preferences',
				kind: 'preferences',
				label:
					surface()?.slots['trigger.label'] ??
					consentLabels().preferenceControls.preferences,
				onSelect: props.preferences.onSelect,
				right: right(),
				style: props.preferences.style,
			});
		}
		return orderItemsForCorner(list, orientation(), trigger.corner());
	});

	let toolbar: HTMLDivElement | undefined;
	// Stable per DevTools instance, so the dock is not placed again on every
	// open and close.
	const dock = createMemo(() => {
		const instance = devTools.instance();
		return instance
			? (placement: DevToolsDock | null) => instance.dock(placement)
			: undefined;
	});
	// Keep a docked DevTools panel beside the toolbar as it moves corners.
	// Skip mid-drag; the drop runs this again.
	createEffect(
		() => ({
			corner: trigger.corner(),
			dragging: trigger.isDragging(),
			place: dock(),
		}),
		({ corner, dragging, place }) => {
			if (!(place && toolbar) || dragging) {
				return;
			}
			return followDevToolsDock(toolbar, corner, place);
		}
	);

	const enabledIds = () =>
		items()
			.filter((item) => !item.disabled)
			.map((item) => item.focusId);
	const [activeItemId, setActiveItemId] = createSignal<string | undefined>(
		undefined
	);
	const tabStopId = createMemo(() => {
		const enabled = enabledIds();
		const active = activeItemId();
		return active !== undefined && enabled.includes(active)
			? active
			: enabled[0];
	});
	const elements = new Map<string, HTMLButtonElement>();

	const slot = useSlotProps(
		() => 'trigger.toolbar',
		() => ({
			baseClass: [
				styles.toolbar,
				CORNER_CLASSES[trigger.corner()],
				{
					[styles.toolbarVertical ?? '']: orientation() === 'vertical',
					[styles.dragging ?? '']: trigger.isDragging(),
					[styles.snapping ?? '']: trigger.isSnapping(),
				},
			],
			class: props.class,
			noStyle: noStyle(),
			style: mergeSlotStyle(props.style, trigger.dragStyle()),
		})
	);

	const selectItem = (event: MouseEvent, item: ToolbarItem): void => {
		if (trigger.endsDrag(event)) {
			return;
		}
		if (item.kind === 'devtools') {
			devTools.instance()?.toggle();
			return;
		}
		item.onSelect?.();
		if (item.kind === 'preferences') {
			trigger.openDialog();
		}
	};

	return (
		<div
			{...slot()}
			aria-label={triggerLabels().toolbarLabel}
			aria-orientation={orientation()}
			data-corner={trigger.corner()}
			data-inth-trigger-toolbar="true"
			data-inth-trigger="true"
			data-disable-animation={theme().disableAnimation ? '' : undefined}
			data-dragging={trigger.isDragging() ? 'true' : undefined}
			data-snapping={trigger.isSnapping() ? 'true' : undefined}
			dir="ltr"
			onKeyDown={(event) => {
				const next = nextToolbarItem(
					enabledIds(),
					tabStopId(),
					event.key,
					orientation()
				);
				if (next === undefined) {
					return;
				}
				event.preventDefault();
				setActiveItemId(next);
				elements.get(next)?.focus();
			}}
			onPointerCancel={(event) => trigger.handlers.onPointerCancel(event)}
			onPointerDown={(event) => trigger.handlers.onPointerDown(event)}
			onPointerMove={(event) => trigger.handlers.onPointerMove(event)}
			onPointerUp={(event) => trigger.handlers.onPointerUp(event)}
			ref={(node) => {
				toolbar = node;
			}}
			role="toolbar"
			tabindex={-1}
		>
			<For
				each={items()}
				keyed={(item) => item.focusId}
			>
				{(item) => (
					<ToolbarButton
						item={item()}
						size={props.size ?? 'md'}
						noStyle={noStyle()}
						rights={right()}
						expanded={devTools.isOpen()}
						tabStop={item().focusId === tabStopId()}
						onSelect={selectItem}
						onFocus={setActiveItemId}
						register={(focusId, element) => {
							if (element) {
								elements.set(focusId, element);
							} else {
								elements.delete(focusId);
							}
						}}
					/>
				)}
			</For>
		</div>
	);
};
