// #region docs:start
import { inthMiddleware } from '@inth/tanstack-start/middleware';
import { createStart } from '@tanstack/react-start';

export const startInstance = createStart(() => ({
	requestMiddleware: [inthMiddleware()],
}));
// #endregion docs:start
