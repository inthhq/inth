/**
 * Rules only contract-2 surfaces use, as one string every framework's
 * session wrapper adds once, so contract-1 stylesheets stay as they are.
 */

export const SESSION_CLASSES = {
	/** A `weight: 'equal'` group (§4.6): one size and one font for every button in it. */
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
export const SESSION_CSS = `@layer components{
.${SESSION_CLASSES.equalWeight}{display:grid!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);grid-auto-rows:1fr;gap:var(--inth-spacing-sm,0.5rem);width:100%;font-size:var(--inth-font-size-sm,0.875rem);font-weight:var(--inth-font-weight-medium,500)}
.${SESSION_CLASSES.equalWeight}>*{width:100%!important;height:100%!important;min-width:0!important;margin:0!important;flex:none!important;font-size:inherit!important;font-weight:inherit!important;white-space:normal;overflow-wrap:anywhere}
@media (max-width:639px){.${SESSION_CLASSES.equalWeight}{grid-auto-flow:row}}
.${SESSION_CLASSES.persistentLinks}{position:fixed;z-index:999998;inset-inline-start:1rem;inset-block-end:1rem;display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;max-width:calc(100vw - 2rem);margin:0;padding:0.25rem 0.5rem;box-sizing:border-box}
.${SESSION_CLASSES.persistentLinks}[${BANNER_OPEN_ATTRIBUTE}]{inset-block-end:auto;inset-block-start:1rem}
.${SESSION_CLASSES.persistentLinks}>a,.${SESSION_CLASSES.persistentLinks}>button,.${SESSION_CLASSES.persistentLinks}>span>a,.${SESSION_CLASSES.persistentLinks}>span>button{display:inline-flex;align-items:center;min-width:24px;min-height:24px}
.${SESSION_CLASSES.optOutIcon}{display:inline-block;flex:none;width:30px;height:14px;margin-inline-start:0.25rem;vertical-align:middle}
@media (max-width:639px){[data-testid="consent-banner-root"][data-container="responsive"]{padding:0}[data-testid="consent-banner-root"][data-container="responsive"] [data-testid="consent-banner-card"]{width:100%;max-width:none;border-end-start-radius:0;border-end-end-radius:0}}
}`;
