/**
 * Rules only contract-2 surfaces use, as one string every framework's
 * session wrapper adds once, so contract-1 stylesheets stay as they are.
 */

import { PAGE_DIR_ATTRIBUTE } from './page-direction';

export const SESSION_CLASSES = {
	/**
	 * A `weight: 'equal'` group (§4.6): one size and one font for every
	 * button in it. It sizes only its own buttons: the group keeps the
	 * width and the side-by-side tracks its footer gives it, on a phone
	 * too, as contract 1's Reject and Accept do.
	 */
	equalWeight: 'inth-equal-weight',
	optOutIcon: 'inth-opt-out-icon',
	/** The required links, shown whatever surface the host mounts (§4.2). */
	persistentLinks: 'inth-persistent-links',
} as const;

/**
 * Set on the required-links region while a banner is open: the region
 * moves to the top edge, clear of every bottom-anchored container.
 */
export const BANNER_OPEN_ATTRIBUTE = 'data-banner-open';

// The region sits above the banner's overlay (999997), level with the
// banner (999998) and before the settings dialog in document order, so the
// dialog's overlay covers it.
//
// The region carries the banner language's `dir`, and its insets read that
// direction, so the start inset puts it on the right in Arabic. Each pair of
// directions picks the inset that keeps it in the document's start corner,
// `<html dir>` or its copy on the script tag's wrapper, as the banner does.
export const SESSION_CSS = `@layer components{
.${SESSION_CLASSES.equalWeight}{display:grid!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);grid-auto-rows:1fr;align-items:stretch;gap:var(--inth-space-sm,0.5rem)}
.${SESSION_CLASSES.equalWeight}>*{width:100%!important;min-width:0!important;margin:0!important;flex:none!important;white-space:normal;overflow-wrap:anywhere}
.${SESSION_CLASSES.persistentLinks}{position:fixed;z-index:999998;inset-inline-start:1rem;inset-block-end:1rem;display:flex;flex-wrap:wrap;align-items:center;gap:0.375rem 0.75rem;max-width:calc(100vw - 2rem);margin:0;padding:0.375rem 0.625rem;box-sizing:border-box;font-size:var(--inth-font-size-sm,0.875rem)}
.${SESSION_CLASSES.persistentLinks}[dir=rtl],:root[dir=rtl] .${SESSION_CLASSES.persistentLinks},[${PAGE_DIR_ATTRIBUTE}=rtl] .${SESSION_CLASSES.persistentLinks}{inset-inline-start:auto;inset-inline-end:1rem}
:root[dir=rtl] .${SESSION_CLASSES.persistentLinks}[dir=rtl],[${PAGE_DIR_ATTRIBUTE}=rtl] .${SESSION_CLASSES.persistentLinks}[dir=rtl]{inset-inline-start:1rem;inset-inline-end:auto}
.${SESSION_CLASSES.persistentLinks}[${BANNER_OPEN_ATTRIBUTE}]{inset-block-end:auto;inset-block-start:1rem}
.${SESSION_CLASSES.persistentLinks}>span{display:inline-flex;align-items:center;gap:0.375rem}
.${SESSION_CLASSES.persistentLinks} output{display:inline-flex;align-items:center;padding:0.125rem 0.5rem;border-radius:var(--inth-radius-full,9999px);font-size:0.75rem;line-height:1.25;background:var(--inth-surface-hover,rgba(15,23,42,0.06));color:var(--inth-text-muted,inherit);border:1px solid var(--inth-border,rgba(15,23,42,0.12))}
.${SESSION_CLASSES.persistentLinks}>a,.${SESSION_CLASSES.persistentLinks}>button,.${SESSION_CLASSES.persistentLinks}>span>a,.${SESSION_CLASSES.persistentLinks}>span>button{display:inline-flex;align-items:center;min-width:24px;min-height:24px}
.${SESSION_CLASSES.optOutIcon}{display:inline-block;flex:none;width:30px;height:14px;margin-inline-start:0.25rem;vertical-align:middle}
}`;
