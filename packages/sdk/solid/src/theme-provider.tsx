import type { ParentComponent } from 'solid-js';

import { GlobalThemeContext } from './context/theme-context';
import type { ThemeContextValue } from './context/theme-context';
import { UIConfigContext } from './use-ui-config';
import type { UIConfigValue } from './use-ui-config';

/** Props for {@link ThemeProvider}. */
export interface ThemeProviderProps {
	/** The theme settings `useTheme` returns below this provider. */
	themeConfig: ThemeContextValue;
	/** The UI config `useUIConfig` returns below this provider. */
	uiConfig: UIConfigValue;
}

/**
 * Provides the theme settings and the UI config to the components below
 * it. `InthProvider` renders it; a test or a story can render it alone to
 * style primitives without a runtime.
 */
export const ThemeProvider: ParentComponent<ThemeProviderProps> = (props) => (
	<UIConfigContext value={() => props.uiConfig}>
		<GlobalThemeContext value={() => props.themeConfig}>
			{props.children}
		</GlobalThemeContext>
	</UIConfigContext>
);
