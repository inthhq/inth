/**
 * `@inth/nitro-ui/testing`: test an app that uses `@inth/nitro-ui`
 * in Jest or Vitest, where no native module exists.
 *
 * {@link createTestConsentClient} builds the real consent client over a fake
 * native core. Pass its `client` to `<InthProvider client>`, set the
 * starting consent, assert what the app committed, change consent from the
 * native side, and answer the simulated native prompt.
 *
 * @example
 * ```tsx
 * import { InthProvider } from '@inth/nitro-ui';
 * import { createTestConsentClient } from '@inth/nitro-ui/testing';
 *
 * const consent = createTestConsentClient({ consent: 'granted' });
 *
 * render(
 *     <InthProvider client={consent.client} autoPresent={false}>
 *         <Screen />
 *     </InthProvider>
 * );
 * ```
 *
 * @packageDocumentation
 */

export { createTestConsentClient } from './create-test-consent-client';
export type {
	CreateTestConsentClientOptions,
	TestConsentClient,
	TestConsentPrompt,
	TestConsentSession,
	TestConsentState,
} from './create-test-consent-client';
export type { FakeAnnouncement } from './create-fake-native-inth';
