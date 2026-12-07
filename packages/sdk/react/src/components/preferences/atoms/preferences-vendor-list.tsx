'use client';

import type { AllConsentNames } from '@inth/sdk/engine';
import type { ReactNode } from 'react';

export interface ConsentWidgetVendorListProps {
	category: AllConsentNames;
	hideHint?: boolean;
	noStyle?: boolean;
}

/**
 * Legacy compound slot retained for `ConsentWidget.VendorList`. On the
 * policies session, vendor rows are rendered by `SessionCategoryGroup`
 * directly from the envelope.
 */
export const ConsentWidgetVendorList = (
	_props: ConsentWidgetVendorListProps
): ReactNode => null;
