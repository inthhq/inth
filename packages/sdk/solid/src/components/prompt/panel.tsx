import * as dialog from '@inth/sdk/ui/styles/sheets/dialog';
import * as expand from '@inth/sdk/ui/styles/sheets/expand';
import { onSettled } from 'solid-js';
import type { Component } from 'solid-js';

import type { SessionSource } from '../../runtime/session-surface';
import {
	SessionCategoryGroup,
	SessionRightsRows,
} from '../../session/privacy-choices-parts';
import type { SurfaceStyleSheet } from './surface-styles';

/**
 * The stylesheets the options need: the in-place panel, then the dialog's
 * rows over it, which carry their own switch and category rows. The prompt
 * renders them beside its own sheets while the options show, never inside
 * the scroll area: a `<style>` there would stop the first rights row
 * matching `:first-child`.
 */
export const PANEL_SHEETS: readonly SurfaceStyleSheet[] = [expand, dialog];

/** Props for {@link PromptPanel}. */
export interface PromptPanelProps {
	/** Prefix for element ids inside the panel. */
	idPrefix: string;
	/** Drop the stock classes. */
	noStyle?: boolean | undefined;
	/** Records under this source; reopened settings record `dialog`. */
	source?: SessionSource;
	/**
	 * Called once the options are in the page, so the prompt can open them
	 * from their folded state and focus the first. The function it returns
	 * runs when the options leave.
	 */
	onReady?: () => (() => void) | undefined;
}

/**
 * The options the consent prompt shows in place, drawn from the policies
 * session's envelope: rights rows first, then the category group with its
 * vendor tables, staged in the session's draft until Save. Its stylesheets
 * are {@link PANEL_SHEETS}, which the prompt renders.
 *
 * @internal
 */
export const PromptPanel: Component<PromptPanelProps> = (props) => {
	onSettled(() => props.onReady?.());

	return (
		<>
			<SessionRightsRows
				surface="consent-banner"
				idPrefix={props.idPrefix}
				source={props.source}
				slotKey="banner.rightsRow"
				noStyle={props.noStyle}
			/>
			<SessionCategoryGroup
				surface="consent-banner"
				idPrefix={props.idPrefix}
				source={props.source}
				noStyle={props.noStyle}
				stale
			/>
		</>
	);
};
