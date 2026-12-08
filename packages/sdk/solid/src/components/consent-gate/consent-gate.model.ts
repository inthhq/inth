import type { AllConsentNames } from '@inth/sdk/engine';
import type { Theme } from '@inth/sdk/ui/theme';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';

import type { ConsentGateButton } from './consent-gate-button';
import type { ConsentGateRoot } from './consent-gate-root';
import type { ConsentGateTitle } from './consent-gate-title';

/** Props for `ConsentGate`. */
export interface ConsentGateProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/**
	 * The content shown once consent is given. It is not rendered before
	 * that, so it sends no request.
	 */
	children?: JSX.Element;
	/** The consent category the content needs. */
	category: AllConsentNames;
	/**
	 * Shown instead of the stock placeholder while consent is not given.
	 */
	placeholder?: JSX.Element;
	/**
	 * Drop the stock classes.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
	/**
	 * A theme for the stock placeholder, merged over the provider's. It is
	 * ignored under `noStyle`.
	 */
	theme?: Theme;
}

/** `ConsentGate` with its parts attached. */
export interface ConsentGateCompoundComponent extends Component<ConsentGateProps> {
	/** The placeholder's box. */
	Root: typeof ConsentGateRoot;
	/** The placeholder's text. */
	Title: typeof ConsentGateTitle;
	/** The button that opens the consent dialog. */
	Button: typeof ConsentGateButton;
}
