/**
 * Native disclosure and touch-target adjustments for the unified folding IAB
 * DOM adapter.
 *
 * A toggle grows to a 44px target around its track by centering it, not by
 * padding: the switch keeps `padding: 0 !important` so host `button` rules
 * cannot change its size, and that beats any padding set here.
 */
export const adapterStyles = `
[data-inth-iab-disclosure] > summary { display: flex; align-items: center; gap: var(--inth-space-sm); box-sizing: border-box; min-height: 44px; padding: calc(var(--inth-space-xs) * 2.5) calc(var(--inth-space-xs) * 3.5); cursor: pointer; list-style: none; }
[data-inth-iab-disclosure] > summary > :last-child { flex: 1; }
[data-inth-iab-disclosure] > summary::-webkit-details-marker { display: none; }
[data-inth-iab-chevron] { display: inline-block; flex: none; color: var(--inth-text-muted); transition: transform 150ms ease; }
[data-inth-iab-disclosure][open] > summary [data-inth-iab-chevron] { transform: rotate(90deg); }
[data-testid="iab-consent-banner-root"] button { touch-action: manipulation; }
[data-inth-iab-toggle] { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; flex: none; }
[data-inth-iab-toggle] > span { flex: none; width: var(--switch-width); height: var(--switch-height); }
[data-inth-iab-vendor-details] { display: block; padding: 0 calc(var(--inth-space-xs) * 3.5) calc(var(--inth-space-xs) * 3.5); font-size: var(--inth-font-size-sm); line-height: var(--inth-line-height-normal); }
[data-inth-iab-vendor-details] h3 { margin: var(--inth-space-md) 0 var(--inth-space-xs); font-size: var(--inth-font-size-sm); font-weight: var(--inth-font-weight-semibold); }
[data-inth-iab-vendor-details] p { margin: var(--inth-space-sm) 0; }
[data-inth-iab-vendor-details] ul { margin: var(--inth-space-xs) 0; padding-inline-start: 1.25rem; }
[data-testid="iab-consent-banner-root"] [hidden] { display: none !important; }
[data-testid="iab-consent-banner-root"] summary:focus-visible { outline: 2px solid var(--inth-text); outline-offset: -2px; }
[data-testid="iab-consent-banner-root"] input[type="search"] { font-size: 16px; }
[data-testid="iab-consent-banner-root"] [role="tab"] > span:last-child { opacity: 1; }
`;
