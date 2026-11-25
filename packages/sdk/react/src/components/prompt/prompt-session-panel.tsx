'use client';

/**
 * The options a contract-2 prompt shows in place: contract 1's rights rows
 * and category group drawn from the envelope (`envelope.parts.RightsRows`,
 * `envelope.parts.CategoryGroup`), with the stylesheets the contract-1
 * options panel loads. Loaded on Customize, or at once by a side Drawer,
 * like that panel.
 */

import type { ReactNode } from 'react';

import { SurfaceStyles } from '../shared/surface-styles';
import { PANEL_SHEETS } from './panel-sheets';

/** Props for {@link PromptSessionPanel}. */
export interface PromptSessionPanelProps {
	noStyle?: boolean;
	/** The envelope's rights rows and category group. */
	children: ReactNode;
}

export const PromptSessionPanel = ({
	noStyle,
	children,
}: PromptSessionPanelProps) => (
	<>
		<SurfaceStyles
			sheets={PANEL_SHEETS}
			noStyle={noStyle}
		/>
		{children}
	</>
);
