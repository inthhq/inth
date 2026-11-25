'use client';

/**
 * The options a contract-2 prompt shows in place: the envelope's settings
 * rows, with the same stylesheets the contract-1 options panel loads.
 * Loaded on Customize, or at once by a side Drawer, like that panel.
 */

import type { ReactNode } from 'react';

import { SurfaceStyles } from '../shared/surface-styles';
import { PANEL_SHEETS } from './panel-sheets';

/** Props for {@link PromptSessionPanel}. */
export interface PromptSessionPanelProps {
	noStyle?: boolean;
	/** The envelope's rows (`envelope.parts.CategoryRows`). */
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
