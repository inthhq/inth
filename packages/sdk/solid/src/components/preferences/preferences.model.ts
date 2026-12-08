import type { JSX } from '@solidjs/web';

import type { InlineLegalLinksProps } from '../parts/inline-legal-links';

/** Props for `ConsentWidget.Root`. */
export interface ConsentWidgetRootProps {
	children?: JSX.Element;
	/**
	 * Give the widget's parts its own `noStyle` and `disableAnimation`.
	 * `false` leaves the surrounding theme settings in place.
	 *
	 * @defaultValue true
	 */
	useProvider?: boolean;
	/** Turn animations off. */
	disableAnimation?: boolean;
	/** Drop the stock classes from the widget and its parts. */
	noStyle?: boolean;
	/** Has no effect on the widget, which is not a modal. */
	scrollLock?: boolean;
	/** Has no effect on the widget, which is not a modal. */
	trapFocus?: boolean;
	/**
	 * The UI source recorded with a choice made here. Defaults to the
	 * surface the widget sits in, else `widget`.
	 */
	uiSource?: string;
}

/** Props for `ConsentWidget`. */
export interface ConsentWidgetProps extends Omit<
	ConsentWidgetRootProps,
	'children'
> {
	/**
	 * Which legal links the widget shows: `undefined` for every link the
	 * provider configures, `null` for none, or the keys to show.
	 */
	legalLinks?: InlineLegalLinksProps['links'];
}
