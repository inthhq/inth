/**
 * Stable key for a deferred root's live (non-display) options. Kept apart
 * from `boot.ts` so client-only providers can watch option changes without
 * pulling SSR boot/script-start modules into the first-load bundle.
 *
 * @packageDocumentation
 * @internal
 */

/**
 * The root props that only shape what the page shows, left out of
 * {@link liveRootKey}: a change to one leaves the plan the root made at
 * mount, and the scripts it starts, as they were. Every other prop, and
 * any added later, wakes a waiting engine when it changes.
 *
 * @internal
 */
export const DISPLAY_ONLY_ROOT_PROPS = ['children'] as const;

/**
 * The same, for the root's `options`: appearance, layout, focus handling
 * and links, which the engine applies when it loads and the stand-in's
 * surfaces read at render.
 *
 * @internal
 */
export const DISPLAY_ONLY_OPTIONS = [
	'colorScheme',
	'components',
	'disableAnimation',
	'i18n',
	'legalLinks',
	'noStyle',
	'preloadDialog',
	'presentation',
	'scrollLock',
	'streamBanner',
	'styles',
	'theme',
	'trapFocus',
] as const;

/** The root props {@link liveRootKey} reads: all of them. @internal */
export interface LiveRootInputs {
	/** The server's consent state: counted by identity and presence. */
	state?: unknown;
	options?: object;
}

const withoutDisplay = (
	value: Readonly<Record<string, unknown>> | undefined,
	display: readonly string[]
): Record<string, unknown> => {
	const kept: Record<string, unknown> = {};
	for (const [name, field] of Object.entries(value ?? {})) {
		if (!display.includes(name)) {
			kept[name] = field;
		}
	}
	return kept;
};

/**
 * An id per object or function, so a new or removed `state`, or a new
 * `callbackOnly` predicate, changes the key.
 */
const identities = new WeakMap<WeakKey, number>();
let lastIdentity = 0;
const identityOf = (value: unknown): unknown => {
	if (
		value === null ||
		(typeof value !== 'object' && typeof value !== 'function')
	) {
		return value ?? null;
	}
	let id = identities.get(value);
	if (id === undefined) {
		lastIdentity += 1;
		id = lastIdentity;
		identities.set(value, id);
	}
	return id;
};

/**
 * A key for a root's live options: every root prop and option except the
 * display-only ones ({@link DISPLAY_ONLY_ROOT_PROPS},
 * {@link DISPLAY_ONLY_OPTIONS}), with `state` by identity. A deferred
 * shell given a different key than at mount (`live` on
 * `DeferredConsentShell`) loads the engine at once. Every value is
 * serialized with sorted keys; a callback counts only by being there, so
 * an inline callback rebuilt each render keeps the key while adding or
 * removing one changes it (the shell reads the latest callbacks at a tap).
 * A `callbackOnly` predicate counts by identity, as the loader remounts a
 * script given a new one.
 * A value that cannot be serialized gives a new key each time, which loads
 * the engine.
 *
 * @param root - The root's merged props.
 * @internal
 */
export const liveRootKey = function liveRootKey(root: LiveRootInputs): string {
	const { options, state, ...rest } = root as LiveRootInputs &
		Record<string, unknown>;
	try {
		return JSON.stringify(
			[
				// A navigation that swaps the server's state, from a grant to a
				// denial or to none, no longer matches the snapshot at mount.
				identityOf(state),
				withoutDisplay(rest, DISPLAY_ONLY_ROOT_PROPS),
				withoutDisplay(
					options as Readonly<Record<string, unknown>> | undefined,
					DISPLAY_ONLY_OPTIONS
				),
			],
			(key, value: unknown) => {
				if (typeof value === 'function') {
					// The loader remounts a script given a new predicate.
					return key === 'callbackOnly' ? `ƒ${identityOf(value)}` : 'ƒ';
				}
				if (value instanceof RegExp) {
					return `${value}`;
				}
				if (value && typeof value === 'object' && !Array.isArray(value)) {
					const sorted: Record<string, unknown> = {};
					for (const name of Object.keys(value).sort()) {
						sorted[name] = (value as Record<string, unknown>)[name];
					}
					return sorted;
				}
				return value;
			}
		);
	} catch {
		return `${Math.random()}`;
	}
};
