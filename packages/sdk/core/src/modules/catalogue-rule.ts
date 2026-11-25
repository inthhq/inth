/**
 * Catalogue loader rules (impl/sdk.md §3.9). A loaded resource may start on
 * any one of several operations (`load: { anyOf }`) only where each listed
 * operation is controlled inside the loaded code by a native signal derived
 * from its own gate; otherwise it needs every one (`allOf`).
 *
 * A rule is trusted only when the catalogue attached it to the script
 * object with {@link withCatalogueLoaderRule}, never from a field a page can
 * write, and its `anyOf` counts only while every listed operation's native
 * signal adapter is running ({@link activateNativeSignal}). Anything else
 * reads as `allOf`.
 *
 * Published only as the internal `@inth/sdk-core/internal/catalogue-rule`
 * subpath, for `@inth/integrations`; the engine's root does not export it.
 *
 * @packageDocumentation
 * @internal
 */

import type { Script } from '../libs/script-loader/script.model';
import type { LoaderRule } from './gate-key';

/** The adapters that can carry an operation's gate into vendor code (D22). */
export type NativeSignalAdapter = 'google-consent-mode' | 'iab-gpp';

/** A loader rule as the catalogue lists it for one script. */
export interface CatalogueLoaderRule {
	readonly load: LoaderRule;
	/**
	 * For `anyOf`: the adapter that signals each listed operation's gate to
	 * the loaded code. An operation without one makes the rule `allOf`.
	 */
	readonly signals?: Readonly<Record<string, NativeSignalAdapter>>;
}

const rules = new WeakMap<Script, CatalogueLoaderRule>();
const runningAdapters = new Map<NativeSignalAdapter, number>();

/**
 * Attach the catalogue's loader rule to a script it built. Only
 * catalogue-backed helpers call this.
 *
 * @internal
 */
export const withCatalogueLoaderRule = function withCatalogueLoaderRule<
	T extends Script,
>(script: T, rule: CatalogueLoaderRule): T {
	rules.set(script, rule);
	return script;
};

/** Keep the catalogue's rule on a copy the loader made of `from`. */
export const inheritCatalogueLoaderRule = function inheritCatalogueLoaderRule<
	T extends Script,
>(from: Script, to: T): T {
	const rule = rules.get(from);
	if (rule) {
		rules.set(to, rule);
	}
	return to;
};

/**
 * Mark an adapter as emitting its native signal from the current gates.
 * Returns the function that unmarks it. Only adapters call this.
 *
 * @internal
 */
export const activateNativeSignal = function activateNativeSignal(
	kind: NativeSignalAdapter
): () => void {
	runningAdapters.set(kind, (runningAdapters.get(kind) ?? 0) + 1);
	let active = true;
	return () => {
		if (!active) {
			return;
		}
		active = false;
		const count = (runningAdapters.get(kind) ?? 1) - 1;
		if (count > 0) {
			runningAdapters.set(kind, count);
		} else {
			runningAdapters.delete(kind);
		}
	};
};

/**
 * The rule a script loads on: the catalogue's, if it attached one. A
 * catalogue `anyOf` stays `anyOf` only in a browser while each listed
 * operation has a running native signal adapter: on a server the adapters
 * run for every request at once, so no one visitor's signal is running.
 */
export const loaderRuleOf = function loaderRuleOf(
	script: Script
): LoaderRule | undefined {
	const rule = rules.get(script);
	if (rule === undefined || !('anyOf' in rule.load)) {
		return rule?.load;
	}
	const { anyOf } = rule.load;
	const signalled =
		typeof window !== 'undefined' &&
		anyOf.every((operation) => {
			const adapter = rule.signals?.[operation];
			return adapter !== undefined && runningAdapters.has(adapter);
		});
	return signalled ? rule.load : { allOf: anyOf };
};
