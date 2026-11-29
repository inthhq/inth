import { createFileRoute } from '@tanstack/react-router';

import { PlaygroundShell } from '../playground/shell';
import { PlaygroundStateProvider } from '../playground/state';

const ShellRoute = () => (
	<PlaygroundStateProvider>
		<PlaygroundShell />
	</PlaygroundStateProvider>
);

export const Route = createFileRoute('/_shell')({
	component: ShellRoute,
	ssr: false,
});
