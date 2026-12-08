import { getCollapsibleState } from '@inth/sdk/ui/primitives/collapsible';
import styles from '@inth/sdk/ui/styles/components/collapsible';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean } from '../dom-props';
import { useCollapsibleContext } from './collapsible-context';

/** Props for {@link CollapsibleContent}. */
export interface CollapsibleContentProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** A class for the innermost element, which holds the children. */
	innerClass?: JSX.ClassValue;
}

/**
 * What the collapsible shows while open. It stays in the DOM while closed,
 * `inert` and `aria-hidden`, so the stylesheet can animate the height. The
 * collapse rules live in the stock classes, so those are always applied.
 */
export const CollapsibleContent: Component<CollapsibleContentProps> = (
	props
) => {
	const root = useCollapsibleContext();
	const rest = omit(props, 'children', 'class', 'innerClass');

	return (
		<div
			aria-hidden={ariaBoolean(!root.open())}
			aria-labelledby={root.triggerId}
			class={[styles.content, props.class]}
			data-slot="collapsible-content"
			data-state={getCollapsibleState(root.open())}
			id={root.contentId}
			inert={!root.open()}
			{...rest}
		>
			<div
				class={styles.contentViewport}
				data-slot="collapsible-content-viewport"
			>
				<div class={[styles.contentInner, props.innerClass]}>
					{props.children}
				</div>
			</div>
		</div>
	);
};
