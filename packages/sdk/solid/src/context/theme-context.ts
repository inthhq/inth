import type { Theme } from '@inth/sdk/ui/theme';
import { createContext } from 'solid-js';
import type { Accessor } from 'solid-js';

/** The theme settings the stock components read. */
export interface ThemeContextValue {
	/** Design tokens, slots and `consentActions` for the components. */
	theme?: Theme;
	/**
	 * Turns animations off. Unset, the visitor's reduced motion setting
	 * decides.
	 */
	disableAnimation?: boolean;
	/**
	 * Drops the stock classes, so the components render unstyled.
	 * @default false
	 */
	noStyle?: boolean;
	/**
	 * Locks page scroll while a modal surface other than the stock banner
	 * and dialog is open: the IAB banner and dialog, and the opt-out and
	 * opt-in confirmations. The stock banner blocks only with
	 * `presentation.prompt.blockUntilChoice`; the stock dialog always does.
	 * @default false
	 */
	scrollLock?: boolean;
	/**
	 * Traps focus in a modal surface other than the stock banner and
	 * dialog. The stock banner traps focus only when it blocks; the stock
	 * dialog always does.
	 * @default true
	 */
	trapFocus?: boolean;
	/**
	 * Light, dark or the system setting. `null` when the provider leaves
	 * the `inth-dark` class alone.
	 * @default 'system'
	 */
	colorScheme?: 'light' | 'dark' | 'system' | null;
}

const DEFAULT_THEME: ThemeContextValue = Object.freeze({
	colorScheme: 'system',
	disableAnimation: false,
	noStyle: false,
	scrollLock: undefined,
	theme: undefined,
	trapFocus: undefined,
});

/**
 * The provider's theme settings. Outside an `InthProvider` it holds the
 * defaults, so a primitive renders with its stock classes on its own.
 */
export const GlobalThemeContext = createContext<Accessor<ThemeContextValue>>(
	() => DEFAULT_THEME
);

/**
 * Theme settings for one subtree, merged over the provider's by
 * `useTheme`. `null` when no subtree overrides them.
 */
export const LocalThemeContext =
	createContext<Accessor<ThemeContextValue> | null>(null);
