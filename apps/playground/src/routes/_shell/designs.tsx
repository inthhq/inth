import { createFileRoute, useNavigate } from '@tanstack/react-router';

import type { PlaygroundState } from '../../playground/state';
import { usePlaygroundState } from '../../playground/state';
import { DesignsGallery } from '../../showcase/designs-gallery';
import { PLACES } from '../../showcase/options';

const DesignsRoute = () => {
	const { state, set } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<DesignsGallery
			onTryInPlayground={(designId, placeTerritory, extras) => {
				const matchedPlace = placeTerritory
					? PLACES.find((p) => p.territory === placeTerritory)?.id
					: undefined;
				const patch: Partial<PlaygroundState> = { design: designId };
				if (matchedPlace) {
					patch.place = matchedPlace;
				}
				if (extras?.iab !== undefined) {
					patch.iab = extras.iab;
				}
				if (extras?.language) {
					patch.language = extras.language;
				}
				set(patch);
				void navigate({ to: '/' });
			}}
			scheme={state.scheme}
		/>
	);
};

export const Route = createFileRoute('/_shell/designs')({
	component: DesignsRoute,
});
