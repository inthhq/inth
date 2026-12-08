import type {
	ConsentExperiment,
	ConsentPresentation,
	LegalLinks,
} from '@inth/sdk/engine';
import type { Theme } from '@inth/sdk/ui/theme';
import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

import type { SolidComponentSlots } from './types/solid-slots.model';

/** The UI config `InthProvider` shares with the stock components. */
export interface UIConfigValue {
	/**
	 * The `components` option with `theme.slots` merged under it: one
	 * attribute bag per part.
	 */
	components?: SolidComponentSlots;
	/** The host's base presentation, before any experiment arm is applied. */
	presentation?: ConsentPresentation;
	/** The configured experiment; the assigned arm lives on the snapshot. */
	experiment?: ConsentExperiment;
	/** The host's base theme, before any experiment arm is applied. */
	theme?: Theme;
	/** The URLs of the policy links the surfaces show. */
	legalLinks?: LegalLinks;
	/** CSP nonce for the `<style>` elements the surfaces render. */
	nonce?: string;
}

const EMPTY_UI_CONFIG: UIConfigValue = Object.freeze({});

/**
 * The provider's UI config. Outside an `InthProvider` it is empty, so a
 * primitive renders without `components` attributes.
 */
export const UIConfigContext = createContext<Accessor<UIConfigValue>>(
	() => EMPTY_UI_CONFIG
);

/**
 * The provider's UI config: `components`, `legalLinks`, `presentation`,
 * `theme` and `nonce`.
 *
 * @returns An accessor of the config; empty outside an `InthProvider`.
 */
export const useUIConfig = function useUIConfig(): Accessor<UIConfigValue> {
	return useContext(UIConfigContext);
};
