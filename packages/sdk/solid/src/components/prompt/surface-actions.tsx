/**
 * The consent prompt's footer: the envelope's actions in the host's order
 * and groups, and a notice's own action.
 */
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import type { PanelNoticeAction } from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	SurfaceAction,
	SurfaceActions,
} from '@inth/sdk/ui/utils/envelope-surface';
import { equalWeight } from '@inth/sdk/ui/utils/surface-parts';
import type { EqualWeight } from '@inth/sdk/ui/utils/surface-parts';
import { createMemo, For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { ariaBoolean } from '../../primitives/dom-props';
import { SessionActionButton } from '../../session/action-button';
import { useSessionRefs } from '../../session/element-refs';
import type { PresentationStyles } from './prompt.model';

/** The stock test id of each footer action on the prompt. */
const ACTION_TEST_IDS: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};

/** Props for {@link PromptActionRow}. */
export interface PromptActionRowProps {
	/** The footer the actions come from: the first layer's or settings'. */
	layer: 'first' | 'settings';
	/** Whether the row sits in a collapsed Banner or Pill, which has no panel. */
	inBar: boolean;
	footer: SurfaceActions | null;
	/** The options show from the start, so nothing opens them. */
	allInOne: boolean;
	/** A notice's Customize is its own action. */
	notice: boolean;
	expanded: boolean;
	/** The id of the panel Customize opens. */
	panelId: string;
	presentation: PresentationStyles;
	noStyle: boolean | undefined;
	onAct: (action: SurfaceAction, layer: 'first' | 'settings') => void;
}

const RowButton: Component<{
	action: SurfaceAction;
	row: PromptActionRowProps;
	weight: EqualWeight;
}> = (props) => {
	const customize = () => props.action === 'customize';

	return (
		<SessionActionButton
			action={props.action}
			layer={props.row.layer}
			isPrimary={
				props.row.footer?.primaryActions.includes(props.action) ?? false
			}
			look={props.weight.shared(props.action)}
			slotKey={props.action === 'save' ? 'banner.saveButton' : undefined}
			aria-expanded={customize() ? ariaBoolean(props.row.expanded) : undefined}
			// The collapsed bar has no panel to point at.
			aria-controls={
				customize() && !props.row.inBar ? props.row.panelId : undefined
			}
			data-testid={ACTION_TEST_IDS[props.action]}
			// Every choice replays a tap made before hydration, with the
			// options open too; Save does not.
			earlyTap={props.action !== 'save'}
			onClick={() => props.row.onAct(props.action, props.row.layer)}
		/>
	);
};

const RowGroup: Component<{
	group: readonly SurfaceAction[];
	row: PromptActionRowProps;
	weight: EqualWeight;
}> = (props) => {
	const slot = useSlotProps(
		() => 'banner.actionGroup',
		() => ({
			baseClass: [
				surfaceStyles.actionGroup,
				props.row.presentation.actionGroup,
				props.weight.groupClass(props.group),
			],
			noStyle: props.row.noStyle,
		})
	);

	return (
		<Show
			when={props.group.length > 1}
			fallback={
				<Show when={props.group[0]}>
					{(action) => (
						<RowButton
							action={action()}
							row={props.row}
							weight={props.weight}
						/>
					)}
				</Show>
			}
		>
			<div
				{...slot()}
				data-testid="consent-banner-footer-sub-group"
			>
				<For each={props.group}>
					{(action) => (
						<RowButton
							action={action}
							row={props.row}
							weight={props.weight}
						/>
					)}
				</For>
			</div>
		</Show>
	);
};

/**
 * One footer of the consent prompt: each envelope action as a button bound
 * to the control it presses, in the host's groups. A `weight: 'equal'`
 * group shares one look. Customize shows only where it opens the options
 * in place, and Save only in settings.
 *
 * It needs an `InthProvider` above it.
 *
 * @internal
 */
export const PromptActionRow: Component<PromptActionRowProps> = (props) => {
	const theme = useTheme();
	const weight = createMemo(() => equalWeight(props.footer, theme().theme));
	const shows = (action: SurfaceAction): boolean =>
		action === 'customize'
			? !(props.allInOne || props.layer === 'settings' || props.notice)
			: !(props.layer === 'first' && action === 'save');
	const groups = createMemo(() =>
		(props.footer?.actionGroups ?? [])
			.map((group) => group.filter(shows))
			.filter((group) => group.length > 0)
	);

	return (
		// Keyed by its actions: the envelope publishes new arrays with every
		// state, and a button that kept its actions keeps its element.
		<For
			each={groups()}
			keyed={(group) => group.join('-')}
		>
			{(group) => (
				<RowGroup
					group={group()}
					row={props}
					weight={weight()}
				/>
			)}
		</For>
	);
};

/** Props for {@link PromptNoticeButton}. */
export interface PromptNoticeButtonProps {
	action: PanelNoticeAction;
	/** Whether the button sits in a collapsed Banner or Pill, which has no panel. */
	inBar: boolean;
	expanded: boolean;
	/** The id of the panel the action opens. */
	panelId: string;
	noStyle: boolean | undefined;
	onPress: (event: MouseEvent) => void;
}

/**
 * A notice's own action, its "Do not sell or share" link: it opens the
 * rights in place and reads as a link, labelled from the pack and bound to
 * its envelope control.
 *
 * It needs an `InthProvider` above it.
 *
 * @internal
 */
export const PromptNoticeButton: Component<PromptNoticeButtonProps> = (
	props
) => {
	const refs = useSessionRefs();
	const bindControl = refs.bind(() => props.action.control.id);
	const slot = useSlotProps(
		() => 'banner.rightLink',
		() => ({ baseClass: surfaceStyles.rightLink, noStyle: props.noStyle })
	);

	return (
		<button
			ref={bindControl}
			type="button"
			{...slot()}
			aria-expanded={ariaBoolean(props.expanded)}
			// The collapsed bar has no panel to point at.
			aria-controls={props.inBar ? undefined : props.panelId}
			// A tap before hydration replays as Customize: the options expand
			// in place.
			data-action="customize"
			data-inth-control={props.action.control.id}
			data-testid="consent-banner-right-link-opt-out"
			onClick={(event) => props.onPress(event)}
		>
			<Show
				when={props.action.label.lang}
				fallback={props.action.label.text}
			>
				<span
					lang={props.action.label.lang}
					dir={props.action.label.dir}
				>
					{props.action.label.text}
				</span>
			</Show>
		</button>
	);
};
