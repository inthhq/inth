import brandingStyles from '@inth/sdk/ui/styles/components/branding';
import { createSignal } from 'solid-js';
import type { Component } from 'solid-js';

import { useTheme } from '../../hooks/use-theme';
import { ConsentTag } from '../tag';
import {
	ConsentWidgetAccordion,
	ConsentWidgetAccordionItems,
} from './accordion';
import { ConsentWidgetOptOut } from './opt-out';
import { ConsentWidgetPolicyActions } from './policy-actions';
import type { ConsentWidgetProps } from './preferences.model';
import { ConsentWidgetRoot } from './root';

/**
 * The inline preference center, for a settings or privacy page: the
 * opt-out block where the policy has one, a switch per category and the
 * policy's actions. The switches stage their choice; Save records it.
 */
export const ConsentWidgetView: Component<ConsentWidgetProps> = (props) => {
	const [openItem, setOpenItem] = createSignal('');
	const theme = useTheme();

	return (
		<ConsentWidgetRoot
			disableAnimation={props.disableAnimation ?? theme().disableAnimation}
			noStyle={props.noStyle ?? theme().noStyle}
			scrollLock={props.scrollLock ?? theme().scrollLock}
			trapFocus={props.trapFocus ?? theme().trapFocus}
			uiSource={props.uiSource}
			useProvider={props.useProvider}
		>
			<ConsentWidgetOptOut />
			<ConsentWidgetAccordion
				type="single"
				value={openItem()}
				onValueChange={(value) => {
					setOpenItem(Array.isArray(value) ? (value[0] ?? '') : value);
				}}
			>
				<ConsentWidgetAccordionItems />
			</ConsentWidgetAccordion>
			<ConsentWidgetPolicyActions />
			<ConsentTag class={brandingStyles.widgetTag} />
		</ConsentWidgetRoot>
	);
};
