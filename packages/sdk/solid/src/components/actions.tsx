import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';
import type { ButtonMode, ButtonSize } from '@inth/sdk/ui/styles/primitives';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { ConsentActionKey } from '@inth/sdk/ui/theme';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import type { EqualWeight } from '@inth/sdk/ui/utils/surface-parts';
import type { JSX } from '@solidjs/web';
import { createMemo, For, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useTheme } from '../hooks/use-theme';
import { useSessionRefs } from '../session/element-refs';
import { mergeSlotProps } from '../utils/merge-slot-props';
import type { SlotPropsInput } from '../utils/merge-slot-props';
import { ConsentButton } from './button';
import type { ConsentButtonProps } from './button';

/** Props for {@link ConsentActions}. */
export interface ConsentActionsProps<Action extends string = string> {
	/** The actions, as one group. */
	actions?: readonly Action[];
	/** The actions, already grouped. It wins over `layout` and `actions`. */
	actionGroups?: readonly (readonly Action[])[];
	/** The actions, where an entry is one action or a group of them. */
	layout?: readonly (Action | readonly Action[])[];
	/** Lays the groups out in a row or a column. Defaults to `row`. */
	direction?: 'row' | 'column';
	/** `fill` stretches the buttons across the root. */
	buttonWidth?: 'fit' | 'fill';
	/** @deprecated Use `buttonWidth` (`'fit'` | `'fill'`). */
	uiProfile?: 'compact' | 'balanced' | 'strict';
	/** The actions drawn as primary. */
	primaryActions?: readonly Action[];
	/** Each action's text. An action without one shows its own name. */
	labels?: Partial<Record<Action, string>>;
	/** Each action's test id. An action it leaves out renders none. */
	testIds?: Partial<Record<Action, string>>;
	/**
	 * The surface's `components` part for the root. A part with
	 * `noStyle: true` drops the root's stock classes.
	 */
	rootAttrs?: SlotPropsInput;
	/** The surface's `components` part for each group. */
	groupAttrs?: SlotPropsInput;
	/**
	 * Test id for the action root. Defaults to `consent-actions`; `null`
	 * renders none.
	 */
	rootTestId?: string | null;
	/** Test id for each action group. */
	groupTestId?: string;
	/** Extra classes for the action root, such as the surface's footer. */
	rootClass?: JSX.ClassValue;
	/** Written to each button's `data-size`. Defaults to `small`. */
	size?: ButtonSize;
	/** Disables every button. */
	disabled?: boolean;
	/** The actions whose buttons are disabled. */
	disabledActions?: readonly Action[];
	/** The mode of primary buttons. Set, the theme's `consentActions` are not read. */
	primaryMode?: ButtonMode;
	/** The mode of the other buttons. Set, the theme's `consentActions` are not read. */
	secondaryMode?: ButtonMode;
	/** Stretches the buttons across the root. It wins over `buttonWidth`. */
	fill?: boolean;
	/** Each button's size. It wins over `size`. */
	buttonSize?: ButtonSize;
	/** The envelope control each action presses, stamped as `data-inth-control`. */
	controls?: Partial<Record<Action, string>>;
	/** One look and one size for a `weight: 'equal'` group. */
	equalWeight?: EqualWeight;
	/** Called with the action of a pressed button. */
	onAction?: (action: Action) => void;
	/** Controls that precede the action groups, such as a notice's rights. */
	leading?: JSX.Element;
}

/** One action's button, bound to the envelope control it presses. */
const ActionButton: Component<
	ConsentButtonProps & { control: string | undefined }
> = (props) => {
	const refs = useSessionRefs();
	const bindControl = refs.bind(() => props.control);
	const rest = omit(props, 'control');

	return (
		<ConsentButton
			ref={bindControl}
			data-inth-control={props.control}
			{...rest}
		/>
	);
};

/**
 * A footer of consent action buttons, for a custom consent UI: groups of
 * stock buttons with the stock layout attributes (`data-direction`,
 * `data-fill`, `data-split`). The theme's `consentActions` pick each
 * button's variant and mode. It records nothing itself; handle `onAction`.
 *
 * @example
 * ```tsx
 * <ConsentActions
 *   layout={[['reject', 'accept'], 'customize']}
 *   primaryActions={['accept']}
 *   labels={{ accept: 'Accept', customize: 'Customize', reject: 'Reject' }}
 *   onAction={(action) => handle(action)}
 * />
 * ```
 */
export const ConsentActions = <Action extends string>(
	props: ConsentActionsProps<Action>
): JSX.Element => {
	const theme = useTheme();
	const groups = createMemo<readonly (readonly Action[])[]>(() => {
		if (props.actionGroups && props.actionGroups.length > 0) {
			return props.actionGroups;
		}
		if (props.layout && props.layout.length > 0) {
			return props.layout.map((group) =>
				typeof group === 'string' ? [group] : group
			);
		}
		return props.actions && props.actions.length > 0 ? [props.actions] : [];
	});
	const direction = () => (props.direction === 'column' ? 'column' : 'row');
	const fills = () => {
		if (typeof props.fill === 'boolean') {
			return props.fill;
		}
		if (props.buttonWidth !== undefined) {
			return props.buttonWidth === 'fill';
		}
		return props.uiProfile === 'strict' || props.uiProfile === 'balanced';
	};
	const isPrimary = (action: Action) =>
		props.primaryActions?.includes(action) ?? false;
	/** Save commits the draft; it is no envelope control of its own. */
	const controlOf = (action: Action) => {
		const control = props.controls?.[action];
		return control === SAVE_CONTROL ? undefined : control;
	};
	// A surface that sets `primaryMode` or `secondaryMode` picks the mode
	// itself. Otherwise the theme's `consentActions` style the buttons.
	const look = (action: Action) => {
		const shared = props.equalWeight?.shared(action);
		if (shared) {
			return shared;
		}
		const primary = isPrimary(action);
		if (props.primaryMode || props.secondaryMode) {
			return {
				mode:
					(primary ? props.primaryMode : props.secondaryMode) ??
					('stroke' as const),
				variant: primary ? ('primary' as const) : ('neutral' as const),
			};
		}
		return resolveActionAppearance(
			theme().theme,
			action as ConsentActionKey,
			primary
		);
	};
	const root = createMemo(() =>
		mergeSlotProps(props.rootAttrs, {
			baseClass: [actionStyles.actionRoot, props.rootClass],
			noStyle: theme().noStyle,
		})
	);
	const group = (actions: readonly Action[]) =>
		mergeSlotProps(props.groupAttrs, {
			baseClass: actionStyles.actionGroup,
			class: props.equalWeight?.groupClass(actions),
			noStyle: theme().noStyle,
		});

	return (
		<div
			{...root()}
			data-testid={
				props.rootTestId === undefined
					? 'consent-actions'
					: (props.rootTestId ?? undefined)
			}
			data-direction={direction()}
			data-fill={fills() ? 'true' : undefined}
			data-split={groups().length > 1 && !fills() ? 'true' : undefined}
		>
			{props.leading}
			<For each={groups()}>
				{(actions) => (
					<div
						{...group(actions)}
						data-testid={props.groupTestId}
						data-direction={direction()}
						data-fill={fills() ? 'true' : undefined}
					>
						<For each={actions}>
							{(action) => (
								<ActionButton
									control={controlOf(action)}
									variant={look(action).variant}
									mode={look(action).mode}
									size={props.buttonSize ?? props.size ?? 'small'}
									disabled={
										props.disabled || props.disabledActions?.includes(action)
									}
									data-action={action}
									data-testid={props.testIds?.[action]}
									onClick={() => props.onAction?.(action)}
								>
									{props.labels?.[action] ?? String(action)}
								</ActionButton>
							)}
						</For>
					</div>
				)}
			</For>
		</div>
	);
};
