// #region docs:expo-config title="app.config.ts"
import type { InthPluginProps } from '@inth/react-native/expo-plugin';
import type { ExpoConfig } from 'expo/config';

const consent: InthPluginProps = {
	consentCategories: ['necessary', 'analytics', 'marketing'],
	projectUrl: 'https://example-inth.inth.app/',
};

const config: ExpoConfig = {
	name: 'My app',
	platforms: ['ios', 'android'],
	plugins: [['@inth/react-native', consent]],
	runtimeVersion: { policy: 'fingerprint' },
	slug: 'my-app',
};
export default config;
// #endregion docs:expo-config
