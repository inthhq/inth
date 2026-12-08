import * as brandingSheet from '@inth/sdk/ui/styles/sheets/branding';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { createMemo, For, useContext } from 'solid-js';
import type { Component } from 'solid-js';

import { GlobalThemeContext } from '../../context/theme-context';
import { useUIConfig } from '../../use-ui-config';

/** A stylesheet from `@inth/sdk/ui/styles/sheets/*`. */
export interface SurfaceStyleSheet {
	/** Names the stylesheet on its `<style data-inth-styles>` element. */
	id: string;
	/** The stylesheet text. */
	css: string;
}

const EMPTY_SHEETS: readonly SurfaceStyleSheet[] = [];

const BRANDING_NO_STYLE_SHEETS: readonly SurfaceStyleSheet[] = [
	tokensSheet,
	brandingSheet,
];

/** Props for {@link SurfaceStyles}. */
export interface SurfaceStylesProps {
	/** The stylesheets, in cascade order. */
	sheets: readonly SurfaceStyleSheet[];
	/** The surface's own `noStyle`. */
	noStyle?: boolean | undefined;
	/** Keep the branding tag's sheets under `noStyle`. */
	keepBranding?: boolean;
}

/**
 * Renders the stylesheets a stock surface needs as `<style>` elements next
 * to it, so an app that imports no Inth stylesheet still gets a styled
 * surface, and a server render carries the rules in its HTML. Each element
 * takes the provider's `nonce`.
 *
 * Under `noStyle` (the surface's or the provider's) it renders nothing, or
 * only the branding tag's sheets with `keepBranding`.
 *
 * @internal
 */
export const SurfaceStyles: Component<SurfaceStylesProps> = (props) => {
	const config = useUIConfig();
	const globalTheme = useContext(GlobalThemeContext);
	const active = createMemo(() => {
		if (props.noStyle || globalTheme().noStyle) {
			return props.keepBranding ? BRANDING_NO_STYLE_SHEETS : EMPTY_SHEETS;
		}
		return props.sheets;
	});

	return (
		<For each={active()}>
			{(sheet) => (
				// As markup, never as text: a server render would escape the
				// `&` of a nested rule.
				<style
					data-inth-styles={sheet.id}
					nonce={config().nonce}
					innerHTML={sheet.css}
				/>
			)}
		</For>
	);
};
