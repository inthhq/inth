'use client';

import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { ConsentActionKey } from '@inth/sdk/ui/theme';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import { Fragment } from 'react';
import type { ComponentType, ReactNode } from 'react';

import type { HeadlessConsentSurfaceState } from '~/component-hooks/use-headless-consent-ui';
import { useTheme } from '~/hooks/use-theme';
import type { CSSPropertiesWithVars, CSSVariables } from '~/types/theme';
import { cnExt as cn } from '~/utils/cn';

import type { ConsentButtonProps } from './primitives/button.types';

export interface PolicyActionRenderProps<TAction extends string> {
	key: string;
	consentAction: TAction;
	isPrimary: boolean;
	style?: CSSPropertiesWithVars<CSSVariables>;
	/** Set for every action of an equal-weight group: one look for all of them (§4.6). */
	variant?: ConsentButtonProps['variant'];
	mode?: ConsentButtonProps['mode'];
}

interface PolicyActionsLayoutProps {
	children?: ReactNode;
	className?: string;
	'data-direction'?: string;
	'data-fill'?: true | undefined;
	'data-split'?: true | undefined;
}

interface PolicyActionsClassNames {
	footerFill?: string;
	footerColumn?: string;
	footerSubGroupFill?: string;
	footerSubGroupColumn?: string;
}

interface PolicyActionsRendererProps<TAction extends string> {
	state: Pick<
		HeadlessConsentSurfaceState<TAction>,
		'actionGroups' | 'primaryActions' | 'shouldFillActions' | 'direction'
	> & {
		/** Contract 2: actions of a `weight: 'equal'` group. */
		equal?: readonly string[];
	};
	Footer: ComponentType<PolicyActionsLayoutProps>;
	FooterSubGroup: ComponentType<PolicyActionsLayoutProps>;
	classNames: PolicyActionsClassNames;
	renderDefaultAction: (
		action: TAction,
		props: PolicyActionRenderProps<TAction>
	) => ReactNode;
	renderAction?: (
		action: TAction,
		props: PolicyActionRenderProps<TAction>
	) => ReactNode;
	/** Rendered inside the footer before the action groups, such as right links. */
	leading?: ReactNode;
}

/**
 * A `weight: 'equal'` group's one look (§4.6): the lead action's theme
 * appearance for every action in it, and the group class that sizes them
 * alike. Nothing outside a contract-2 session.
 */
export const useEqualWeight = function useEqualWeight(state: {
	equal?: readonly string[];
	primaryActions: readonly string[];
}): {
	equal: readonly string[];
	shared: Pick<ConsentButtonProps, 'mode' | 'variant'> | undefined;
	groupClass: (group: readonly string[]) => string | undefined;
} {
	const { theme } = useTheme();
	const equal = state.equal ?? [];
	const [lead] = equal;
	const appearance =
		lead === undefined
			? undefined
			: resolveActionAppearance(
					theme,
					lead as ConsentActionKey,
					state.primaryActions.includes(lead)
				);
	const shared = appearance && {
		mode: appearance.mode as ConsentButtonProps['mode'],
		variant: (appearance.variant === 'primary'
			? 'primary'
			: 'neutral') as ConsentButtonProps['variant'],
	};
	return {
		equal,
		groupClass: (group) =>
			shared && group.some((a) => equal.includes(a))
				? SESSION_CLASSES.equalWeight
				: undefined,
		shared,
	};
};

export const PolicyActionsRenderer = <TAction extends string>({
	state,
	Footer,
	FooterSubGroup,
	classNames,
	renderDefaultAction,
	renderAction,
	leading,
}: PolicyActionsRendererProps<TAction>) => {
	const { shouldFillActions } = state;
	const { shared, equal, groupClass } = useEqualWeight(state);
	const isColumn = state.direction === 'column';
	const isSplit = state.actionGroups.length > 1;
	const actionStyle = shouldFillActions
		? ({
				flex: 1,
				width: '100%',
			} satisfies CSSPropertiesWithVars<CSSVariables>)
		: undefined;

	return (
		<Footer
			className={cn(
				actionStyles.actionRoot,
				shouldFillActions && classNames.footerFill,
				isColumn && classNames.footerColumn
			)}
			data-direction={state.direction}
			data-fill={shouldFillActions ? true : undefined}
			data-split={isSplit && !shouldFillActions ? true : undefined}
		>
			{leading}
			{state.actionGroups.map((group, groupIndex) => (
				<FooterSubGroup
					key={`group-${group.join('-') || groupIndex}`}
					className={cn(
						actionStyles.actionGroup,
						shouldFillActions && classNames.footerSubGroupFill,
						isColumn && classNames.footerSubGroupColumn,
						groupClass(group)
					)}
					data-direction={state.direction}
					data-fill={shouldFillActions ? true : undefined}
				>
					{group.map((action) => {
						const itemKey = `action-${action}`;
						const renderProps: PolicyActionRenderProps<TAction> = {
							consentAction: action,
							isPrimary: state.primaryActions.includes(action),
							key: itemKey,
							style: actionStyle,
							...(shared && equal.includes(action) ? shared : undefined),
						};

						return (
							<Fragment key={itemKey}>
								{renderAction?.(action, renderProps) ??
									renderDefaultAction(action, renderProps)}
							</Fragment>
						);
					})}
				</FooterSubGroup>
			))}
		</Footer>
	);
};
