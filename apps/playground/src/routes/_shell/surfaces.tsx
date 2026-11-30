import { createFileRoute, useNavigate } from '@tanstack/react-router';

import type { PlaygroundState } from '../../playground/state';
import { usePlaygroundState } from '../../playground/state';
import { PLACES } from '../../showcase/options';
import { SurfacesPage } from '../../showcase/pages/surfaces-page';

const SurfacesRoute = () => {
	const { state, set } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<SurfacesPage
			onOpenInPlayground={({ design, placeTerritory }) => {
				const matched = PLACES.find((p) => p.territory === placeTerritory)?.id;
				const patch: Partial<PlaygroundState> = { design };
				if (matched) {
					patch.place = matched;
				}
				set(patch);
				void navigate({ to: '/' });
			}}
			scheme={state.scheme}
		/>
	);
};

export const Route = createFileRoute('/_shell/surfaces')({
	component: SurfacesRoute,
});
