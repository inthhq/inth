import type { KernelBranding } from '@inth/sdk/engine';
import type { CornerPosition } from '@inth/sdk/ui/utils/trigger-utils';
import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

import type { UseDraggableReturn } from './use-draggable';

/** What the trigger's parts read from `ConsentBannerTrigger.Root`. */
export interface TriggerContextValue {
	/** The corner the trigger sits in. */
	corner: Accessor<CornerPosition>;
	/** Whether a drag is in progress. */
	isDragging: Accessor<boolean>;
	/** Whether the trigger is moving to a new corner. */
	isSnapping: Accessor<boolean>;
	/** Whether a click ends a drag; it spends the guard. */
	endsDrag: UseDraggableReturn['endsDrag'];
	/** The pointer handlers of the draggable element. */
	handlers: UseDraggableReturn['handlers'];
	/** The transform that follows the pointer during a drag. */
	dragStyle: UseDraggableReturn['dragStyle'];
	/** The branding the backend sent. */
	branding: Accessor<KernelBranding>;
	/** Whether the trigger stands for the opt-out link. */
	isOptOut: Accessor<boolean>;
	/** Opens the preference dialog. */
	openDialog: () => void;
	/** Whether the trigger shows. */
	isVisible: Accessor<boolean>;
}

/** `null` outside a `ConsentBannerTrigger.Root`. */
export const TriggerContext = createContext<TriggerContextValue | null>(null);

/**
 * The trigger context of the nearest `ConsentBannerTrigger.Root`.
 *
 * @throws {Error} When called outside a `ConsentBannerTrigger.Root`.
 */
export const useTriggerContext =
	function useTriggerContext(): TriggerContextValue {
		const context = useContext(TriggerContext);
		if (!context) {
			throw new Error(
				'ConsentBannerTrigger components must be used within a ConsentBannerTrigger.Root'
			);
		}
		return context;
	};
