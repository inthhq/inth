'use client';

import brandingStyles from '@inth/sdk/ui/styles/components/branding';
import { useState } from 'react';

import type { AccordionRootProps } from '~/components/shared/ui/accordion';
import { BrandingTag } from '~/components/shared/ui/branding-tag';
import { useTheme } from '~/hooks/use-theme';

import {
	ConsentWidgetAccordion,
	ConsentWidgetAccordionItems,
} from './atoms/accordion';
import { ConsentWidgetOptOut } from './atoms/opt-out';
import { ConsentWidgetRoot } from './atoms/root';
import { ConsentWidgetPolicyActions } from './policy-actions';
import type { ConsentWidgetProps } from './preferences.model';

export const ConsentWidget = ({
	noStyle: localNoStyle,
	disableAnimation: localDisableAnimation,
	scrollLock: localScrollLock,
	trapFocus: localTrapFocus,
	...props
}: ConsentWidgetProps) => {
	const [openItem, setOpenItem] = useState('');

	const globalTheme = useTheme();

	const mergedProps = {
		disableAnimation: localDisableAnimation ?? globalTheme.disableAnimation,
		noStyle: localNoStyle ?? globalTheme.noStyle,
		scrollLock: localScrollLock ?? globalTheme.scrollLock,
		trapFocus: localTrapFocus ?? globalTheme.trapFocus,
		...props,
	};

	return (
		<ConsentWidgetRoot {...mergedProps}>
			<ConsentWidgetOptOut />
			<ConsentWidgetAccordion
				type="single"
				value={openItem}
				onValueChange={(value: NonNullable<AccordionRootProps['value']>) => {
					setOpenItem(Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));
				}}
			>
				<ConsentWidgetAccordionItems />
			</ConsentWidgetAccordion>
			<ConsentWidgetPolicyActions />
			<BrandingTag className={brandingStyles.widgetTag} />
		</ConsentWidgetRoot>
	);
};
