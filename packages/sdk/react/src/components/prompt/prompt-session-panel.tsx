'use client';

/**
 * The options a contract-2 prompt shows in place: contract 1's rights rows
 * and category group drawn from the envelope (`SessionRightsRows`,
 * `SessionCategoryGroup`), with the stylesheets the contract-1 options panel
 * loads. Loaded on Customize, or at once by a side Drawer, like that panel.
 */

import { wakeKernelSession } from '@inth/sdk/iab-support';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSource } from '~/context/session-surface-context';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import {
	SessionCategoryGroup,
	SessionRightsRows,
} from '~/session/privacy-choices-parts';
import { useKernel } from '~/use-kernel';

import { SurfaceStyles, useSurfaceSheetsReady } from '../shared/surface-styles';
import { PANEL_SHEETS } from './panel-sheets';

/** Props for {@link PromptSessionPanel}. */
export interface PromptSessionPanelProps {
	idPrefix?: string;
	noStyle?: boolean;
	source?: SessionSource;
	/**
	 * Called once the options have rendered with their rules in the page, so
	 * the prompt can open them from their folded state and focus the first.
	 */
	onReady?: () => void;
	/** Custom envelope rows, or omitted to render the default rights + category group. */
	children?: ReactNode;
}

export const PromptSessionPanel = ({
	children,
	idPrefix,
	noStyle,
	onReady,
	source,
}: PromptSessionPanelProps) => {
	const kernel = useKernel();
	const envelope = useSessionSurface();
	const sheetsReady = useSurfaceSheetsReady(PANEL_SHEETS, noStyle);
	useBrowserLayoutEffect(() => {
		if (sheetsReady) {
			onReady?.();
		}
	}, [onReady, sheetsReady]);
	useEffect(() => {
		if (sheetsReady) {
			void wakeKernelSession(kernel);
		}
	}, [kernel, sheetsReady]);
	const RightsRows = envelope?.parts.RightsRows ?? SessionRightsRows;
	const CategoryGroup = envelope?.parts.CategoryGroup ?? SessionCategoryGroup;
	return (
		<>
			<SurfaceStyles
				sheets={PANEL_SHEETS}
				noStyle={noStyle}
			/>
			{/* With their rules, never before: a sheet still loading would
			    show the rows unfolded. */}
			{sheetsReady
				? (children ??
					(idPrefix ? (
						<>
							<RightsRows
								surface="consent-banner"
								idPrefix={idPrefix}
								source={source}
								slotKey="banner.rightsRow"
								noStyle={noStyle}
							/>
							<CategoryGroup
								surface="consent-banner"
								idPrefix={idPrefix}
								source={source}
								noStyle={noStyle}
								stale
							/>
						</>
					) : null))
				: null}
		</>
	);
};
