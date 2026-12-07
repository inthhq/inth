// #region docs:server-function-middleware title="src/consent-state.ts"
import { inthMiddleware } from '@inth/tanstack-start/middleware';
import { createConsentStateHandler } from '@inth/tanstack-start/server';
import { createServerFn } from '@tanstack/react-start';

export const getConsentState = createServerFn({ method: 'GET' })
	.middleware([inthMiddleware()])
	.handler(createConsentStateHandler());
// #endregion docs:server-function-middleware
