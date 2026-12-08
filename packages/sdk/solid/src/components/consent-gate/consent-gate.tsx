import type { AllConsentNames } from '@inth/sdk/engine';
import {
	children,
	createMemo,
	Match,
	omit,
	Show,
	Switch,
	useContext,
} from 'solid-js';
import type { Component } from 'solid-js';

import {
	useConsentGate,
	useConsentGateCopy,
} from '../../component-hooks/use-consent-gate';
import { LocalThemeContext } from '../../context/theme-context';
import type { ThemeContextValue } from '../../context/theme-context';
import { ConsentGateButton } from './consent-gate-button';
import { ConsentGateRoot } from './consent-gate-root';
import { ConsentGateTitle } from './consent-gate-title';
import type { ConsentGateProps } from './consent-gate.model';

const NO_THEME: ThemeContextValue = Object.freeze({});

const DefaultPlaceholder: Component<{
	category: AllConsentNames;
	noStyle: boolean | undefined;
	policyBlocked: boolean;
	policyBlockedMessage: string;
}> = (props) => {
	const copy = useConsentGateCopy(() => props.category);

	return (
		<ConsentGateRoot
			dir={copy().dir}
			noStyle={props.noStyle}
		>
			<ConsentGateTitle
				category={props.category}
				noStyle={props.noStyle}
			>
				{props.policyBlocked ? props.policyBlockedMessage : undefined}
			</ConsentGateTitle>
			<Show when={!props.policyBlocked}>
				<ConsentGateButton
					category={props.category}
					noStyle={props.noStyle}
				/>
			</Show>
		</ConsentGateRoot>
	);
};

/**
 * Renders its children only while a consent category is allowed, and a
 * placeholder with a button that opens the consent dialog until then. Use
 * it around embedded content such as an iframe, a video or a third-party
 * widget.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentGate category="marketing">
 *   <iframe src="https://www.youtube.com/embed/MtN1YnoL46Q" />
 * </ConsentGate>
 * ```
 */
export const ConsentGate: Component<ConsentGateProps> = (props) => {
	// Registers the category with the provider.
	const gate = useConsentGate(() => props.category);
	const state = createMemo(() => gate().state);
	const outerTheme = useContext(LocalThemeContext);
	// The gate's own `noStyle` and `theme`, else what an outer subtree set.
	const localTheme = (): ThemeContextValue =>
		props.noStyle !== undefined || props.theme !== undefined
			? { noStyle: props.noStyle, theme: props.theme }
			: (outerTheme?.() ?? NO_THEME);
	const placeholder = children(() => props.placeholder);
	const rest = omit(
		props,
		'category',
		'children',
		'noStyle',
		'placeholder',
		'theme'
	);

	return (
		<div {...rest}>
			<Switch>
				<Match when={state() === 'granted'}>{props.children}</Match>
				<Match when={state() === 'denied' || state() === 'policy-blocked'}>
					<LocalThemeContext value={localTheme}>
						{placeholder() || (
							<DefaultPlaceholder
								category={props.category}
								noStyle={props.noStyle}
								policyBlocked={state() === 'policy-blocked'}
								policyBlockedMessage={gate().policyBlockedMessage}
							/>
						)}
					</LocalThemeContext>
				</Match>
			</Switch>
		</div>
	);
};
