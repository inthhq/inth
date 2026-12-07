// #region docs:rn-do-not-sell-link title="do-not-sell-link.tsx"
import { useOptOut, useOptOutState } from '@inth/react-native';
import { Button, Text } from 'react-native';

export const DoNotSellLink = () => {
	const state = useOptOutState();
	const optOut = useOptOut();
	if (!state.available) {
		return null;
	}
	if (state.honored) {
		return <Text>You opted out of the sale and sharing of your data.</Text>;
	}
	return (
		<Button
			title="Do Not Sell or Share My Personal Information"
			onPress={() => optOut({ uiSource: 'widget' })}
		/>
	);
};
// #endregion docs:rn-do-not-sell-link
