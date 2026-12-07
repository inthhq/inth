import { createFileRoute, useNavigate } from '@tanstack/react-router';

import type { PlaygroundState } from '../../playground/state';
import { usePlaygroundState } from '../../playground/state';
import { PLACES } from '../../showcase/options';
import { LanguagesPage } from '../../showcase/pages/languages-page';

const LanguagesRoute = () => {
	const { state, set } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<LanguagesPage
			onOpenInPlayground={({ design, language, placeTerritory }) => {
				const matched = PLACES.find((p) => p.territory === placeTerritory)?.id;
				const patch: Partial<PlaygroundState> = { design, language };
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

export const Route = createFileRoute('/_shell/languages')({
	component: LanguagesRoute,
});
