import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean } from '../../primitives/dom-props';
import { SwitchRoot } from '../../primitives/switch/switch-root';
import { useIABPanel } from './iab-panel-context';

/** The chevron of a row that folds; it turns when `open`. @internal */
export const ChevronIcon: Component<{
	class?: JSX.ClassValue;
	open: boolean;
}> = (props) => (
	<svg
		aria-hidden="true"
		class={props.class}
		data-open={ariaBoolean(props.open)}
		fill="none"
		height="14"
		stroke="currentColor"
		stroke-linecap="round"
		stroke-linejoin="round"
		stroke-width="2"
		viewBox="0 0 24 24"
		width="14"
	>
		<path d="m9 18 6-6-6-6" />
	</svg>
);

const ExternalLinkIcon: Component = () => (
	<svg
		aria-hidden="true"
		fill="none"
		height="12"
		stroke="currentColor"
		stroke-linecap="round"
		stroke-linejoin="round"
		stroke-width="2"
		viewBox="0 0 24 24"
		width="12"
	>
		<path d="M15 3h6v6" />
		<path d="M10 14 21 3" />
		<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
	</svg>
);

/** A vendor's policy link, opened in a new tab; nothing without a URL. @internal */
export const VendorExternalLink: Component<{
	href: string | null | undefined;
	label: string;
}> = (props) => {
	const panel = useIABPanel();
	return (
		<Show when={props.href}>
			{(href) => (
				<a
					class={panel.cls(iabStyles.vendorLink)}
					href={href()}
					rel="noopener noreferrer"
					target="_blank"
				>
					<span>{props.label}</span>
					<ExternalLinkIcon />
				</a>
			)}
		</Show>
	);
};

/** The small switch of an IAB row, named by `label`. @internal */
export const IABSwitch: Component<{
	label: string;
	checked: boolean;
	onChange: (next: boolean) => void;
}> = (props) => {
	const panel = useIABPanel();
	return (
		<SwitchRoot
			aria-label={props.label}
			checked={props.checked}
			noStyle={panel.noStyle()}
			onCheckedChange={(next) => props.onChange(next)}
			size="small"
		/>
	);
};
