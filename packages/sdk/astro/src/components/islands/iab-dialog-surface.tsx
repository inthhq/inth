/**
 * The IAB TCF preference centre, on its own chunk.
 *
 * The TCF surface is only loaded when an IAB policy opens the TCF dialog.
 */

import { ConsentDraftProvider, InthProvider } from '@inth/react';
import { ConsentDialogHost } from '@inth/react/headless';
import { IABConsentDialog } from '@inth/react/iab';
import type { ConsentRuntime } from '@inth/sdk/runtime';

import type { DialogPresentationOptions } from '../../ui/build-provider-props';

/** Props the React dialog adapter passes in. */
export interface IABDialogSurfaceProps {
	runtime: ConsentRuntime;
	options: DialogPresentationOptions;
	/** Which preference-centre tab to open on. */
	tab?: 'purposes' | 'vendors';
}

const IABDialogSurface = ({ runtime, options, tab }: IABDialogSurfaceProps) => (
	<ConsentDialogHost>
		<InthProvider
			runtime={runtime}
			options={options}
		>
			<ConsentDraftProvider>
				<IABConsentDialog initialTab={tab} />
			</ConsentDraftProvider>
		</InthProvider>
	</ConsentDialogHost>
);

export default IABDialogSurface;
