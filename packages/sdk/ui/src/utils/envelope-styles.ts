/**
 * Rules only contract-2 surfaces use, as one string every framework's
 * session wrapper adds once, so contract-1 stylesheets stay as they are.
 */

export const SESSION_CLASSES = {
	/**
	 * A `weight: 'equal'` group (§4.6): one size and one font for every
	 * button in it. It sizes only its own buttons: the group keeps the
	 * width and the side-by-side tracks its footer gives it, on a phone
	 * too, as contract 1's Reject and Accept do.
	 */
	equalWeight: 'inth-equal-weight',
	optOutIcon: 'inth-opt-out-icon',
} as const;

export const SESSION_CSS = `@layer components{
.${SESSION_CLASSES.equalWeight}{display:grid!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);grid-auto-rows:1fr;align-items:stretch;gap:var(--inth-space-sm,0.5rem)}
.${SESSION_CLASSES.equalWeight}>*{width:100%!important;min-width:0!important;margin:0!important;flex:none!important;white-space:normal;overflow-wrap:anywhere}
.${SESSION_CLASSES.optOutIcon}{display:inline-block;flex:none;width:30px;height:14px;margin-inline-start:0.25rem;vertical-align:middle}
}`;
