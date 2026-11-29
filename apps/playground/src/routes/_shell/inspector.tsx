import { createFileRoute } from '@tanstack/react-router';

import { usePlaygroundState } from '../../playground/state';

const InspectorRoute = () => {
	const { detailsUrl } = usePlaygroundState();

	return (
		<div className="size-full">
			{/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin interactive policy inspector frame. */}
			<iframe
				className="size-full border-0"
				key={detailsUrl}
				src={detailsUrl}
				title="Developer Policy Inspector"
			/>
		</div>
	);
};

export const Route = createFileRoute('/_shell/inspector')({
	component: InspectorRoute,
});
