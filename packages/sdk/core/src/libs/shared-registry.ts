/**
 * State that every copy of a module on the page shares.
 *
 * A lazy chunk built self-contained (see `rslib.config.ts`) carries its own
 * copy of the modules it imports, so loading it never splits them out of a
 * page's first-load chunks. A module that keeps per-kernel state keeps it
 * here, keyed by a global symbol, so its copies read and write the same
 * state. Keys are kernel objects, so two Inth installs on one page never
 * see each other's entries.
 *
 * @packageDocumentation
 */

/**
 * The page's one value for `name`, made by `create` the first time any
 * copy asks.
 *
 * @internal
 */
export const sharedRegistry = function sharedRegistry<Value>(
	name: string,
	create: () => Value
): Value {
	const key = Symbol.for(`inth.${name}`);
	const scope = globalThis as unknown as Record<symbol, Value | undefined>;
	let value = scope[key];
	if (value === undefined) {
		value = create();
		scope[key] = value;
	}
	return value;
};
