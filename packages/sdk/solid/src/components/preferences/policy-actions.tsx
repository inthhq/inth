import type { PresentationAction } from '@inth/sdk/engine';
import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';
import type { ButtonMode } from '@inth/sdk/ui/styles/primitives';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentDraft } from '../../draft';
import { useSessionSurface } from '../../hooks';
import { SessionLinks, useEqualWeight } from '../../session/links';
import {
	ConsentWidgetAcceptAllButton,
	ConsentWidgetRejectButton,
	ConsentWidgetSaveButton,
} from './buttons';
import { ConsentWidgetFooter, ConsentWidgetFooterSubGroup } from './footer';

/** What `renderAction` receives for one footer action. */
export interface ConsentWidgetPolicyActionRenderProps {
	/** A stable key for the action. */
	key: string;
	/** The action, for the theme's `consentActions` and `data-action`. */
	consentAction: PresentationAction;
	/** Whether the policy makes this the primary action. */
	isPrimary: boolean;
	/** Set for every action of an equal-weight group: one look for all. */
	variant?: 'primary' | 'neutral';
	/** Set for every action of an equal-weight group: one look for all. */
	mode?: ButtonMode;
}

/** Props for {@link ConsentWidgetPolicyActions}. */
export interface ConsentWidgetPolicyActionsProps {
	/**
	 * Draws one action instead of the stock button. Returning `undefined`
	 * or `null` keeps the stock button.
	 */
	renderAction?: (
		action: PresentationAction,
		props: ConsentWidgetPolicyActionRenderProps
	) => JSX.Element;
}

const EMPTY_GROUPS: readonly (readonly PresentationAction[])[] = [];
const EMPTY_ACTIONS: readonly PresentationAction[] = [];

const DefaultAction: Component<{
	action: PresentationAction;
	render: ConsentWidgetPolicyActionRenderProps;
}> = (props) => {
	const look = () => ({
		consentAction: props.render.consentAction,
		isPrimary: props.render.isPrimary,
		mode: props.render.mode,
		variant: props.render.variant,
	});

	return (
		// The widget has no button for `customize` or `dismiss`.
		<>
			<Show when={props.action === 'accept'}>
				<ConsentWidgetAcceptAllButton {...look()} />
			</Show>
			<Show when={props.action === 'reject'}>
				<ConsentWidgetRejectButton {...look()} />
			</Show>
			<Show when={props.action === 'save'}>
				<ConsentWidgetSaveButton {...look()} />
			</Show>
		</>
	);
};

/**
 * The widget's footer: the policy's rights, then its actions in the
 * policy's groups and order. A group the policy weighs equally renders
 * every action with one look and one size.
 *
 * It needs a `ConsentWidget.Root` above it.
 *
 * @example
 * ```tsx
 * <ConsentWidget.PolicyActions
 *   renderAction={(action, props) =>
 *     action === 'save' ? <MySaveButton primary={props.isPrimary} /> : undefined
 *   }
 * />
 * ```
 */
export const ConsentWidgetPolicyActions: Component<
	ConsentWidgetPolicyActionsProps
> = (props) => {
	const draft = useConsentDraft();
	const surface = useSessionSurface();
	const groups = () =>
		(surface()?.settings?.actionGroups as
			| readonly (readonly PresentationAction[])[]
			| undefined) ?? EMPTY_GROUPS;
	const primaryActions = () =>
		(surface()?.settings?.primaryActions as
			| readonly PresentationAction[]
			| undefined) ?? EMPTY_ACTIONS;
	const equal = useEqualWeight(() => surface()?.settings);
	const renderPropsOf = (
		action: PresentationAction
	): ConsentWidgetPolicyActionRenderProps => ({
		consentAction: action,
		isPrimary: primaryActions().includes(action),
		key: `action-${action}`,
		...equal().shared(action),
	});

	return (
		<>
			<Show when={draft().isStale && !surface()}>
				<div role="alert">
					The privacy policy changed. Review the current choices before saving.{' '}
					<button
						type="button"
						onClick={() => draft().reset()}
					>
						Review choices
					</button>
				</div>
			</Show>
			<ConsentWidgetFooter
				class={actionStyles.actionRoot}
				data-direction="row"
				data-split={groups().length > 1 ? 'true' : undefined}
			>
				<Show when={surface()}>
					<SessionLinks layer="settings" />
				</Show>
				<For each={groups()}>
					{(group) => (
						<ConsentWidgetFooterSubGroup
							class={[actionStyles.actionGroup, equal().groupClass(group)]}
							data-direction="row"
						>
							<For each={group}>
								{(action) =>
									props.renderAction?.(action, renderPropsOf(action)) ?? (
										<DefaultAction
											action={action}
											render={renderPropsOf(action)}
										/>
									)
								}
							</For>
						</ConsentWidgetFooterSubGroup>
					)}
				</For>
			</ConsentWidgetFooter>
		</>
	);
};
