import type { ConsentActionStyle, Theme } from './types';

/**
 * Where a theme merged by `mergePolicyAppearanceTheme` keeps the policy's
 * button looks, apart from the site's `consentActions`. Only the surface
 * knows which actions are primary, so `resolveActionAppearance` layers them
 * in at render time.
 *
 * A symbol key survives the object spreads adapters use to copy a theme, and
 * never reaches the public `Theme` type or JSON. `Symbol.for` gives every
 * bundled copy of this module the same key.
 *
 * @internal
 */
export const POLICY_ACTION_LOOKS: unique symbol = Symbol.for(
	'inth.policyActionLooks'
);

/** The actions a policy's `buttonStyle` and `emphasis` give a look to. */
export type PolicyActionKey = 'accept' | 'reject' | 'customize' | 'dismiss';

/**
 * The policy's look for each action it styles, plus `primary` for a primary
 * action that has no look of its own, such as Save in preferences.
 */
export type PolicyActionLooks = Readonly<
	Record<PolicyActionKey | 'primary', ConsentActionStyle>
>;

/** A theme that may carry a policy's action looks. @internal */
export type ThemeWithPolicyActionLooks = Theme & {
	readonly [POLICY_ACTION_LOOKS]?: PolicyActionLooks;
};
