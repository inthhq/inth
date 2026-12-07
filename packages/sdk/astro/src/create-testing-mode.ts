/**
 * The in-memory session testing transport, in its own module so the browser
 * client loads it with a dynamic import only when a test page starts.
 *
 * @internal
 */
export {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';
export type { SessionTestingTransportOptions } from '@inth/sdk/testing';
