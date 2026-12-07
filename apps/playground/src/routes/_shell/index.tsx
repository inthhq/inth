import { createFileRoute } from '@tanstack/react-router';

import { LivePreviewPage } from '../../playground/live-preview';

export const Route = createFileRoute('/_shell/')({
	component: LivePreviewPage,
});
