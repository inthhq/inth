import { booleanAttribute } from '@angular/core';

/**
 * `booleanAttribute` for an input whose `undefined` means "use the
 * provider's setting": a bare attribute (`<inth-consent-banner noStyle>`)
 * reads as `true`, `"false"` as `false`, and an unbound input stays
 * `undefined`.
 */
export const optionalBooleanAttribute = (value: unknown): boolean | undefined =>
	value === undefined ? undefined : booleanAttribute(value);
