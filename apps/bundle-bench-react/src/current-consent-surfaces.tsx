import { createElement } from 'react';

import {
	ConsentBanner,
	InthProvider,
} from '../../../packages/sdk/react/src/index';
import { testing } from '../../../packages/sdk/react/src/testing';
import { benchmarkConsentOptions } from './fixtures';

export const CurrentConsentSurfaces = () => (
	<InthProvider
		options={{
			...benchmarkConsentOptions,
			mode: testing({ territory: 'DE' }),
		}}
	>
		<ConsentBanner />
	</InthProvider>
);

export default createElement(CurrentConsentSurfaces);
