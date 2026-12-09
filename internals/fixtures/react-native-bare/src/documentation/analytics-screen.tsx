// #region docs:testing-screen title="analytics-screen.tsx"
import { useConsent, useSaveConsents } from '@inth/react-native';
import { Pressable, Text, View } from 'react-native';

export const AnalyticsScreen = () => {
	const analytics = useConsent('analytics');
	const saveConsents = useSaveConsents();

	return (
		<View>
			<Text>{analytics ? 'Analytics on' : 'Analytics off'}</Text>
			<Pressable
				accessibilityRole="button"
				onPress={() => {
					void saveConsents('all');
				}}
			>
				<Text>Accept all</Text>
			</Pressable>
		</View>
	);
};
// #endregion docs:testing-screen
