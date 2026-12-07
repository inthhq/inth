/**
 * Which factories `manifest()` from `@inth/sdk/transports/manifest-browser`
 * built. A module of its own, importing nothing at runtime, so the runtime can
 * recognize genuine manifest factories without loading the browser manifest
 * transport or mistaking a custom factory that copies manifest properties.
 */
import type { ProviderTransportFactory } from './mode';

/**
 * Every factory `manifest()` returned. Membership, not the factory's own
 * `type`, decides whether a function passed as `mode` is a genuine manifest
 * factory rather than a custom contract-1 wrapper.
 *
 * @internal
 */
export const manifestFactories = new WeakSet<ProviderTransportFactory>();
