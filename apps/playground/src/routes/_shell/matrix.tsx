import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { usePlaygroundState } from '../../playground/state';
import { MatrixView } from '../../showcase/matrix-view';
import { PLACES } from '../../showcase/options';

const MatrixRoute = () => {
	const { state, set } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<MatrixView
			defaultScheme={state.scheme}
			onOpenInPlayground={(payload) => {
				const matchedPlace =
					PLACES.find((p) => p.territory === payload.placeTerritory)?.id ??
					'uk';
				set({
					age: payload.age,
					design: payload.design,
					gpc: payload.gpc,
					iab: payload.iab,
					language: payload.language,
					layout: {
						block: payload.block,
						close: payload.close,
						edgeStyle: state.layout.edgeStyle,
						position: payload.position,
						type: payload.containerType,
					},
					place: matchedPlace,
					scheme: payload.scheme,
					tools: payload.tools,
					viewport: payload.viewport,
				});
				void navigate({ to: '/' });
			}}
		/>
	);
};

export const Route = createFileRoute('/_shell/matrix')({
	component: MatrixRoute,
});
