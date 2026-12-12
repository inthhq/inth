/**
 * `@inth/solid/devtools`: the Inth DevTools panel for a Solid app, bound to
 * the nearest `InthProvider`.
 *
 * The panel code lives in this entry only. Load the entry with `lazy()`
 * behind a development check, so a production build leaves it out.
 *
 * @example
 * ```tsx
 * import { lazy, Loading } from 'solid-js';
 *
 * const DevTools = import.meta.env.DEV
 *   ? lazy(() => import('@inth/solid/devtools'))
 *   : null;
 *
 * export const ConsentDevTools = () =>
 *   DevTools ? (
 *     <Loading>
 *       <DevTools />
 *     </Loading>
 *   ) : null;
 * ```
 *
 * @packageDocumentation
 */
import { createDevTools } from '@inth/sdk/devtools';
import type {
	DevToolsInstance,
	DevToolsOptions,
	DevToolsPosition,
	DevToolsTab,
} from '@inth/sdk/devtools';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, untrack } from 'solid-js';

import { useConsentContext } from './context';
import { useResolvedPresentation } from './hooks';
import { attachDevToolsLauncher } from './use-dev-tools-launcher';

/**
 * Props for {@link ConsentDevTools}: everything `createDevTools()` from
 * `@inth/sdk/devtools` takes, except the kernel and the container, which
 * come from the provider.
 */
export interface ConsentDevToolsProps extends Omit<
	DevToolsOptions,
	'container' | 'embedded' | 'kernel'
> {
	/**
	 * Keeps the panel from mounting, and removes a mounted one.
	 *
	 * @defaultValue false
	 */
	disabled?: boolean;
}

/** Another props name for {@link InthDevTools}. */
export type InthDevToolsProps = ConsentDevToolsProps;

/** Props name for the {@link DevTools} alias. */
export type DevToolsProps = ConsentDevToolsProps;

/** The options that recreate the panel when they change. */
interface PanelView extends Pick<
	DevToolsOptions,
	'defaultOpen' | 'defaultTab' | 'maxEvents' | 'position' | 'shadow'
> {
	/** The categories `getConsentCategories` returns, sorted, as one string. */
	categories: string | undefined;
}

const sameView = (
	previous: PanelView | null,
	next: PanelView | null
): boolean =>
	previous === next ||
	(previous !== null &&
		next !== null &&
		previous.categories === next.categories &&
		previous.defaultOpen === next.defaultOpen &&
		previous.defaultTab === next.defaultTab &&
		previous.maxEvents === next.maxEvents &&
		previous.position === next.position &&
		previous.shadow === next.shadow);

/**
 * Mounts the Inth DevTools panel for the nearest `InthProvider`: consent
 * state, scripts, location, policy, IAB, events and actions.
 *
 * It renders nothing where you place it. In the browser the panel and its
 * launcher mount in a shadow root on `document.body`, and are removed with
 * the component. A server render does nothing.
 *
 * While a `ConsentBannerTrigger` for the same provider is visible, the
 * trigger shows the DevTools button and the panel opens beside it.
 *
 * A change to `position`, `defaultOpen`, `defaultTab`, `maxEvents`,
 * `shadow`, or to the categories `getConsentCategories` returns, recreates
 * the panel. `clearRecords`, `getPresentation` and `getConsentCategories`
 * are read when the panel calls them, so a new function takes effect
 * without that.
 *
 * @returns `null`.
 * @throws {Error} When rendered outside an `InthProvider`.
 * @example
 * ```tsx
 * <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
 *   <ConsentBanner />
 *   <ConsentDevTools position="bottom-left" />
 * </InthProvider>
 * ```
 */
export const ConsentDevTools = (props: ConsentDevToolsProps): JSX.Element => {
	const context = useConsentContext();
	const presentation = useResolvedPresentation();
	const { kernel } = context;

	// A getter can return a new array with the same categories on every
	// call. The sorted string changes only when the categories do.
	const view = createMemo(
		(): PanelView | null => {
			if (props.disabled) {
				return null;
			}
			const categories = props.getConsentCategories?.();
			return {
				categories: categories && [...new Set(categories)].sort().join(','),
				defaultOpen: props.defaultOpen,
				defaultTab: props.defaultTab,
				maxEvents: props.maxEvents,
				position: props.position,
				shadow: props.shadow,
			};
		},
		{ equals: sameView }
	);

	// The panel is not reactive: it calls these each time it draws, the first
	// time from inside the effect below. `untrack` gives it the current value
	// there without a tracking scope; `view` is what follows the categories.
	const clearRecords = () =>
		untrack(() => (props.clearRecords ?? context.clearRecords)());
	const getConsentCategories = () =>
		untrack(
			() => props.getConsentCategories?.() ?? context.runtime.consentCategories
		);
	const getPresentation = () =>
		untrack(() =>
			props.getPresentation ? props.getPresentation() : presentation()
		);

	// The apply phase runs in the browser only, after the component mounts.
	createEffect(view, (settings) => {
		if (!settings) {
			return;
		}
		// A visible `ConsentBannerTrigger` for the same kernel can render the
		// launcher instead.
		const devTools = attachDevToolsLauncher(
			kernel,
			createDevTools({
				clearRecords,
				defaultOpen: settings.defaultOpen,
				defaultTab: settings.defaultTab,
				getConsentCategories,
				getPresentation,
				kernel,
				maxEvents: settings.maxEvents,
				position: settings.position,
				shadow: settings.shadow,
			})
		);
		return () => devTools.destroy();
	});

	return null;
};

/** Short name for {@link ConsentDevTools}. */
export const DevTools = ConsentDevTools;

/** Another name for {@link ConsentDevTools}. */
export const InthDevTools = ConsentDevTools;

export default ConsentDevTools;

export type {
	DevToolsInstance,
	DevToolsOptions,
	DevToolsPosition,
	DevToolsTab,
};
