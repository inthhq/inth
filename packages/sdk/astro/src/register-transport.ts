import type { ResolveTransport } from './transport-resolvers.model';

/** Set by the engine module; see {@link registerTransport}. */
let pageTransport: ResolveTransport | null = null;

/**
 * Pick how the page turns the serialized mode into a policies session
 * contract. Call before `boot()`.
 *
 * @param resolve - Turns the resolved options into a policies session contract.
 * @internal
 */
export const registerTransport = function registerTransport(
	resolve: ResolveTransport
): void {
	pageTransport = resolve;
};

/**
 * The contract resolver the engine module registered, or `null`.
 *
 * @internal
 */
export const registeredTransport =
	function registeredTransport(): ResolveTransport | null {
		return pageTransport;
	};
