/**
 * Property normalisation shared by `/v1` transports and the schema-3 session.
 *
 * @internal
 */

import {
	V1_PROPERTY_MAX_LENGTH,
	V1_PROPERTY_PATTERN,
} from '@inth/sdk-schema/types';

/**
 * A host name or app ID as a property: lowercase, less one trailing dot.
 * `undefined` when the result is not a property the backend accepts, such
 * as a URL or an IPv6 address.
 */
export const toProperty = (host: string): string | undefined => {
	const property = host.toLowerCase().replace(/\.$/u, '');
	return property.length <= V1_PROPERTY_MAX_LENGTH &&
		V1_PROPERTY_PATTERN.test(property)
		? property
		: undefined;
};
