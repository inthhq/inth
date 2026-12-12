import type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import * as triggerSheet from '@inth/sdk/ui/styles/sheets/trigger';
import type { CornerPosition } from '@inth/sdk/ui/utils/trigger-utils';
import { Portal } from '@solidjs/web';
import type { JSX } from '@solidjs/web';
import { createSignal, onSettled, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentBannerTrigger } from '../../component-hooks/use-panel-trigger';
import { useConsentContext } from '../../context';
import { useBranding } from '../../hooks';
import { SurfaceStyles } from '../prompt/surface-styles';
import type { SurfaceStyleSheet } from '../prompt/surface-styles';
import { TriggerContext } from './trigger-context';
import type { TriggerContextValue } from './trigger-context';
import { useDraggable } from './use-draggable';

/** The tokens, then the trigger's rules. */
const SHEETS: readonly SurfaceStyleSheet[] = [tokensSheet, triggerSheet];

/** Props for {@link TriggerRoot}. */
export interface TriggerRootProps {
	children?: JSX.Element;
	/**
	 * The corner the trigger starts in.
	 *
	 * @defaultValue 'bottom-right'
	 */
	defaultPosition?: CornerPosition;
	/**
	 * Keep the corner the visitor chose in `localStorage`.
	 *
	 * @defaultValue true
	 */
	persistPosition?: boolean;
	/**
	 * When the trigger shows.
	 *
	 * @defaultValue 'always'
	 */
	showWhen?: ConsentBannerTriggerVisibility;
	/**
	 * Replaces the `showWhen` calculation with a value the host computed.
	 * The toolbar uses it, so app-owned actions stay mounted while only the
	 * built-in preferences action follows the prompt state.
	 */
	visible?: boolean;
	/** Called with the corner the trigger moved to. */
	onPositionChange?: (position: CornerPosition) => void;
	/** Called when the trigger is pressed, before the dialog opens. */
	onClick?: () => void;
}

/**
 * Holds the trigger's corner, drag and visibility, and renders its
 * children at the end of `document.body` while the trigger shows, after
 * the stylesheets they need. It renders in the browser only.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentBannerTrigger.Root>
 *   <ConsentBannerTrigger.Button>
 *     <ConsentBannerTrigger.Icon />
 *   </ConsentBannerTrigger.Button>
 * </ConsentBannerTrigger.Root>
 * ```
 */
export const TriggerRoot: Component<TriggerRootProps> = (props) => {
	const consent = useConsentContext();
	const branding = useBranding();
	const trigger = useConsentBannerTrigger({
		onClick: () => props.onClick?.(),
		showWhen: () => props.showWhen,
	});
	const isVisible = () => props.visible ?? trigger.isVisible();
	const draggable = useDraggable({
		defaultPosition: () => props.defaultPosition,
		onPositionChange: (position) => props.onPositionChange?.(position),
		persistPosition: () => props.persistPosition,
	});
	const [mounted, setMounted] = createSignal(false);
	onSettled(() => {
		setMounted(true);
	});
	const context: TriggerContextValue = {
		branding,
		corner: draggable.corner,
		dragStyle: draggable.dragStyle,
		endsDrag: draggable.endsDrag,
		handlers: draggable.handlers,
		isDragging: draggable.isDragging,
		isOptOut: trigger.isOptOut,
		isSnapping: draggable.isSnapping,
		isVisible,
		openDialog: trigger.openDialog,
	};

	return (
		// After a prompt the banner owes, so the page reads prompt, links,
		// trigger.
		<Show when={mounted() && isVisible() && !consent.promptPending()}>
			<Portal mount={document.body}>
				<TriggerContext value={context}>
					<SurfaceStyles sheets={SHEETS} />
					{props.children}
				</TriggerContext>
			</Portal>
		</Show>
	);
};
