import type {
	Model,
	PresentationAction,
	ResolvedConsentPresentation,
} from '@inth/sdk/engine';

import type { InlineLegalLinksProps } from '../parts/inline-legal-links';
import type { SurfaceStyleSheet } from './surface-styles';

/** The prompt's resolved containers, for desktop and phone. */
export type PromptContainer = NonNullable<
	ResolvedConsentPresentation['container']
>;

/** Class names of one container's sheet (`consent-card`, `consent-banner`, `consent-pill` or `consent-drawer`). */
export type PresentationStyles = Readonly<Record<string, string>>;

/** What the stock `ConsentBanner` passes on to the prompt. */
export interface PromptSurfaceOptions {
	container: PromptContainer;
	noStyle?: boolean | undefined;
	disableAnimation?: boolean | undefined;
	legalLinks?: InlineLegalLinksProps['links'] | undefined;
	models?: Model[] | undefined;
	uiSource?: string | undefined;
	/** Show the first layer when a choice is owed. `false`: only when reopened. */
	showPrompt?: boolean | undefined;
	/**
	 * The first-layer actions the policy allows, in the host's order and
	 * groups. The envelope's footer decides what shows; this is kept for
	 * parity with `@inth/react`, which passes it and does not read it.
	 */
	actionGroups?: readonly (readonly PresentationAction[])[] | undefined;
	/** Called once the prompt's elements are in the page. */
	onPlaced?: (() => void) | undefined;
}

/** {@link PromptSurfaceOptions} with one container's stylesheets and classes. */
export interface PromptSurfaceProps extends PromptSurfaceOptions {
	/** Tokens, buttons, the shell and this container's sheet, in cascade order. */
	sheets: readonly SurfaceStyleSheet[];
	presentation: PresentationStyles;
}
