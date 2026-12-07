import { createFileRoute } from '@tanstack/react-router';

import { SchemeSyncedIframe } from '../../playground/scheme-iframe';
import { usePlaygroundState } from '../../playground/state';

const InspectorRoute = () => {
	const { detailsBaseUrl, state } = usePlaygroundState();

	return (
		<div className="size-full">
			<SchemeSyncedIframe
				baseSrc={detailsBaseUrl}
				className="size-full border-0"
				scheme={state.scheme}
				title="Developer Policy Inspector"
			/>
		</div>
	);
};

export const Route = createFileRoute('/_shell/inspector')({
	component: InspectorRoute,
});
