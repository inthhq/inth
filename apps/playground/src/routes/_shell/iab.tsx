import { createFileRoute, useNavigate } from '@tanstack/react-router';

import type { PlaygroundState } from '../../playground/state';
import { usePlaygroundState } from '../../playground/state';
import { PLACES } from '../../showcase/options';
import { IabPage } from '../../showcase/pages/iab-page';

const IabRoute = () => {
	const { state, set } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<IabPage
			onOpenInPlayground={({ design, language, placeTerritory }) => {
				const matched = PLACES.find((p) => p.territory === placeTerritory)?.id;
				const patch: Partial<PlaygroundState> = {
					design,
					iab: true,
					language,
				};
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

export const Route = createFileRoute('/_shell/iab')({
	component: IabRoute,
});
