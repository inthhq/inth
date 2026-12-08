// #region docs:api-reject-button title="src/reject-button.tsx"
import { useSaveConsents } from '@inth/solid';

export const RejectButton = () => {
	const save = useSaveConsents();
	return (
		<button
			type="button"
			onClick={() => {
				void save('none');
			}}
		>
			Reject optional
		</button>
	);
};
// #endregion docs:api-reject-button
