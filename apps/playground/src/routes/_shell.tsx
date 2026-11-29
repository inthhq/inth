import { createFileRoute } from '@tanstack/react-router';

import { PlaygroundShell } from '../playground/shell';

export const Route = createFileRoute('/_shell')({
	component: PlaygroundShell,
	ssr: false,
});
