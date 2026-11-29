import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { usePlaygroundState } from '../../playground/state';
import { ComparePage } from '../../showcase/pages/compare-page';

const CompareRoute = () => {
	const { state, keys, set } = usePlaygroundState();
	const navigate = useNavigate();

	return (
		<ComparePage
			age={state.age}
			currentPlace={state.place}
			gpc={state.gpc}
			keys={keys}
			onAgeChange={(age) => set({ age })}
			onGpcChange={(gpc) => set({ gpc })}
			onPickPlace={(id) => {
				set({ place: id });
				void navigate({ to: '/' });
			}}
			onToolsChange={(tools) => set({ tools })}
			tools={state.tools}
		/>
	);
};

export const Route = createFileRoute('/_shell/compare')({
	component: CompareRoute,
});
