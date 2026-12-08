/**
 * Label rendering helper shared by Angular's contract-2 session surfaces.
 */
import type { Renderer2 } from '@angular/core';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import type {
	SurfaceControl,
	SurfaceLabel,
	SurfaceText,
} from '@inth/sdk/ui/utils/envelope-surface';
import {
	OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

/**
 * Appends a control's label, with `lang` and `dir` when it is in another
 * language than the surface (§5.4), and the CPPA icon for a right that
 * asks for it (§4.6), as React's `ControlLabel` and `OptOutIcon` render.
 *
 * @internal
 */
export const appendControlLabel = function appendControlLabel(
	renderer: Renderer2,
	parent: Element,
	text: SurfaceText,
	control: SurfaceControl,
	resolved?: SurfaceLabel | null
): void {
	// Pack wording only (contract 2): a label the pack did not send renders
	// nothing and is already listed in the controller's errors.
	const own = resolved === undefined ? text.labelOf(control) : resolved;
	if (own && own.lang === text.language) {
		renderer.appendChild(parent, renderer.createText(own.text));
	} else if (own) {
		const span = renderer.createElement('span');
		renderer.setAttribute(span, 'lang', own.lang);
		renderer.setAttribute(span, 'dir', getTextDirection(own.lang));
		renderer.appendChild(span, renderer.createText(own.text));
		renderer.appendChild(parent, span);
	}
	if (control.icon !== OPT_OUT_ICON_KIND) {
		return;
	}
	const svg = renderer.createElement('svg', 'svg');
	for (const [name, value] of [
		['aria-hidden', 'true'],
		['focusable', 'false'],
		['class', SESSION_CLASSES.optOutIcon],
		['data-testid', 'consent-opt-out-icon'],
		['viewBox', OPT_OUT_ICON.viewBox],
		['width', String(OPT_OUT_ICON.width)],
		['height', String(OPT_OUT_ICON.height)],
	] as const) {
		renderer.setAttribute(svg, name, value);
	}
	for (const { d, fill } of OPT_OUT_ICON.paths) {
		const path = renderer.createElement('path', 'svg');
		renderer.setAttribute(path, 'd', d);
		renderer.setAttribute(path, 'fill', fill);
		renderer.appendChild(svg, path);
	}
	renderer.appendChild(parent, svg);
};
