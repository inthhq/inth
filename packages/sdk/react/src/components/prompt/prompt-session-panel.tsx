'use client';

/**
 * The options a contract-2 prompt shows in place: contract 1's rights rows
 * and category group drawn from the envelope (`envelope.parts.RightsRows`,
 * `envelope.parts.CategoryGroup`), with the stylesheets the contract-1
 * options panel loads. Loaded on Customize, or at once by a side Drawer,
 * like that panel.
 */

import type { ReactNode } from 'react';

import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';

import { SurfaceStyles, useSurfaceSheetsReady } from '../shared/surface-styles';
import { PANEL_SHEETS } from './panel-sheets';

/** Props for {@link PromptSessionPanel}. */
export interface PromptSessionPanelProps {
	noStyle?: boolean;
	/**
	 * Called once the options have rendered with their rules in the page, so
	 * the prompt can open them from their folded state and focus the first.
	 */
	onReady?: () => void;
	/** The envelope's rights rows and category group. */
	children: ReactNode;
}

export const PromptSessionPanel = ({
	noStyle,
	onReady,
	children,
}: PromptSessionPanelProps) => {
	const sheetsReady = useSurfaceSheetsReady(PANEL_SHEETS, noStyle);
	useBrowserLayoutEffect(() => {
		if (sheetsReady) {
			onReady?.();
		}
	}, [onReady, sheetsReady]);
	return (
		<>
			<SurfaceStyles
				sheets={PANEL_SHEETS}
				noStyle={noStyle}
			/>
			{/* With their rules, never before: a sheet still loading would
			    show the rows unfolded. */}
			{sheetsReady ? children : null}
		</>
	);
};
