import type { KernelIABState } from '@inth/sdk/engine';
import type { HeadlessIABVendorId } from '@inth/sdk/iab/headless';
import type { ResolvedIABCopy } from '@inth/sdk/surface-state';
import { createContext, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

import type { IABClasses } from './iab-classes';
import type { IABControls } from './use-iab';

/** What the rows of the IAB preference centre read from the panel. */
export interface IABPanelValue extends IABClasses {
	/** The CMP's selection and vendor list. */
	state: Accessor<Readonly<KernelIABState> | null>;
	/** The CMP's edits. */
	controls: IABControls;
	/** The IAB copy in the active language. */
	copy: Accessor<ResolvedIABCopy>;
	/** Whether the surface renders unstyled. */
	noStyle: Accessor<boolean>;
	/** Opens the Vendors tab on one vendor. */
	selectVendor: (vendorId: HeadlessIABVendorId) => void;
}

/** Set by `IABFoldingPanel` for the rows under it. @internal */
export const IABPanelContext = createContext<IABPanelValue>();

/**
 * The panel a row sits in.
 *
 * @throws {Error} When called outside `IABFoldingPanel`.
 * @internal
 */
export const useIABPanel = function useIABPanel(): IABPanelValue {
	return useContext(IABPanelContext);
};
