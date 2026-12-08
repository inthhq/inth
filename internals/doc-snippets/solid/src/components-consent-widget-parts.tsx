// #region docs:components-consent-widget-parts title="src/privacy-settings.tsx"
import { ConsentWidget } from '@inth/solid';
import { createSignal } from 'solid-js';

export const PrivacySettings = () => {
	const [open, setOpen] = createSignal<string | string[]>('');

	return (
		<ConsentWidget.Root>
			<ConsentWidget.OptOut />
			<ConsentWidget.Accordion
				type="single"
				value={open()}
				onValueChange={setOpen}
			>
				<ConsentWidget.AccordionItems />
			</ConsentWidget.Accordion>
			<ConsentWidget.PolicyActions />
		</ConsentWidget.Root>
	);
};
// #endregion docs:components-consent-widget-parts
