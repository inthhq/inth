import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import type {
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import {
	OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import type { SessionSurface } from '../runtime/session-surface';

/**
 * Bundlers replace `process.env.NODE_ENV` at build time, so production
 * bundles drop the report behind it.
 */
declare const process: { env: { NODE_ENV?: string } };
const reported = new Set<string>();

/**
 * Reports, once per control, a prop that tried to replace a locked label.
 * It logs an error in development; the override is ignored either way.
 *
 * @param control - The locked control.
 * @param what - What the caller tried to replace, such as `text`.
 */
export const refuseOverride = function refuseOverride(
	control: SurfaceControl,
	what: string
): void {
	const key = `${control.id}:${what}`;
	if (reported.has(key)) {
		return;
	}
	reported.add(key);
	try {
		if (process.env.NODE_ENV !== 'production') {
			console.error(
				`@inth/solid: ${control.id} is locked; its ${what} comes from the pack and the override is ignored.`
			);
		}
	} catch {
		// No bundler and no `process`: nothing to report to.
	}
};

/** Props for {@link ControlLabel}. */
export interface ControlLabelProps {
	surface: SessionSurface;
	control: SurfaceControl;
	/** A label already resolved. Left out, it is read from the surface. */
	label?: SurfaceLabel | null;
}

/**
 * A control's label from the pack. A label in another language than the
 * surface is wrapped in a `span` with its `lang` and `dir`. A control the
 * pack sent no label for renders nothing.
 */
export const ControlLabel: Component<ControlLabelProps> = (props) => {
	const label = () =>
		props.label === undefined
			? props.surface.text.labelOf(props.control)
			: props.label;

	return (
		<Show when={label()}>
			{(resolved) => (
				<Show
					when={resolved().lang !== props.surface.text.language}
					fallback={resolved().text}
				>
					<span
						lang={resolved().lang}
						dir={getTextDirection(resolved().lang)}
					>
						{resolved().text}
					</span>
				</Show>
			)}
		</Show>
	);
};

/**
 * The CPPA opt-out icon in its official colours, for a right that asks for
 * it with `icon: 'ca-privacy-options'`. Any other control renders nothing.
 */
export const OptOutIcon: Component<{ control: SurfaceControl }> = (props) => (
	<Show when={props.control.icon === OPT_OUT_ICON_KIND}>
		<svg
			aria-hidden="true"
			// Solid's types leave out `focusable`, which keeps old Edge from
			// putting the icon in the Tab order.
			ref={(node) => node.setAttribute('focusable', 'false')}
			class={SESSION_CLASSES.optOutIcon}
			data-testid="consent-opt-out-icon"
			viewBox={OPT_OUT_ICON.viewBox}
			width={OPT_OUT_ICON.width}
			height={OPT_OUT_ICON.height}
		>
			<For each={OPT_OUT_ICON.paths}>
				{(path) => (
					<path
						d={path.d}
						fill={path.fill}
					/>
				)}
			</For>
		</svg>
	</Show>
);
