/**
 * The session's view, in a module of its own with no engine import: the
 * snapshot type names it, and `@inth/sdk` declarations must not name the
 * policy-packs engine.
 */

export type SessionStatus = 'pending' | 'ready' | 'refreshing' | 'failed';

export interface SessionView {
	readonly status: SessionStatus;
	readonly contract: 1 | 2;
	/** The last server revision (`root` for a subject with no events). */
	readonly revision: string;
	/** Acts not yet acknowledged. */
	readonly pending: number;
	readonly firstLayer: 'none' | 'notice' | 'choice';
	readonly policy: string | null;
	/** The view is for another age than the site's current input: every gate reads closed (§3.3). */
	readonly held: boolean;
	/** Canonical choice purposes evaluated on the live session's gate input, when present. */
	readonly choicePurposes?: readonly string[];
}
