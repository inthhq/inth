import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { usePlaygroundState } from '../../playground/state';
import { CodeBuilderPage } from '../../showcase/pages/code-builder-page';

const CodeRoute = () => {
	const { state, place, keys, set, setLayout } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<CodeBuilderPage
			delivery={state.delivery}
			design={state.design}
			iab={state.iab}
			keys={keys}
			language={state.language}
			layout={state.layout}
			onDeliveryChange={(delivery) => set({ delivery })}
			onDesignChange={(design) => set({ design })}
			onIabChange={(iab) => set({ iab })}
			onLanguageChange={(language) => set({ language })}
			onLayoutChange={(layout) => setLayout(layout)}
			onOpenLivePreview={() => {
				void navigate({ to: '/' });
			}}
			onPlaceChange={(id) => set({ place: id })}
			placeId={state.place}
			placeTerritory={place.territory}
		/>
	);
};

export const Route = createFileRoute('/_shell/code')({
	component: CodeRoute,
});
