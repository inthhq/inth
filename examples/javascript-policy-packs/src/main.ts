// #region docs:init
import { init, policyPacks } from '@inth/sdk/hosted';

init({
	contract: policyPacks(),
	// Your Inth project URL, from VITE_INTH_PROJECT_URL in .env.
	projectUrl: import.meta.env.VITE_INTH_PROJECT_URL as string,
});
// #endregion docs:init
