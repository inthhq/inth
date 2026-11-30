/**
 * What the stock banner hands the consent prompt, and how it loads one
 * container at a time.
 *
 * @packageDocumentation
 */

import { InjectionToken } from '@angular/core';
import type { Type } from '@angular/core';
import type { ConsentContainer, PresentationAction } from '@inth/sdk/engine';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import type { SurfaceLayout } from '@inth/sdk/ui/utils/envelope-surface';

import type { SurfaceStyleSheet } from '../core/consent-styles';
import type { LegalLinkSelection } from '../shared/inline-legal-links';

/** Class names of one container's sheet (`consent-card`, `consent-banner` or `consent-drawer`). */
export type ContainerStyles = Readonly<Record<string, string>>;

/** One container: its stylesheets, in cascade order, and its class names. */
export interface ContainerModule {
	readonly sheets: readonly SurfaceStyleSheet[];
	readonly styles: ContainerStyles;
}

/** What the stock `<inth-consent-banner>` passes on to the prompt. */
export interface PromptSurfaceOptions {
	readonly container: SurfaceLayout;
	readonly actionGroups: readonly (readonly PresentationAction[])[];
	readonly noStyle: boolean;
	readonly disableAnimation: boolean;
	readonly legalLinks: LegalLinkSelection | undefined;
	readonly hideBranding: boolean;
}

/** The prompt component the loaded chunk renders. */
export interface PromptSurfaceType {
	readonly options: unknown;
	readonly containerModule: unknown;
}

/** Loaders for the prompt and each container, one chunk each. */
export interface PromptLoaders {
	readonly surface: () => Promise<Type<PromptSurfaceType>>;
	readonly container: (
		type: ConsentContainer['type']
	) => Promise<ContainerModule>;
}

/**
 * Loads the consent prompt and the container it shows. One chunk per
 * container, each naming its own stylesheet, so a page downloads only the
 * container it shows; a page that never owes a choice downloads none.
 *
 * @internal
 */
export const PROMPT_LOADERS = new InjectionToken<PromptLoaders>(
	'INTH_PROMPT_LOADERS',
	{
		factory: () => ({
			container: async (type) => {
				switch (type) {
					case 'banner':
						return await importChunk(
							() => import('./strip'),
							(module) => module.BANNER_CONTAINER
						);
					case 'pill':
						return await importChunk(
							() => import('./pill-container'),
							(module) => module.PILL_CONTAINER
						);
					case 'drawer':
						return await importChunk(
							() => import('./drawer-container'),
							(module) => module.DRAWER_CONTAINER
						);
					default:
						return await importChunk(
							() => import('./card-container'),
							(module) => module.CARD_CONTAINER
						);
				}
			},
			surface: () =>
				importChunk(
					() => import('./prompt-surface'),
					(module) =>
						typeof module.PromptSurface === 'function'
							? module.PromptSurface
							: undefined
				),
		}),
	}
);
