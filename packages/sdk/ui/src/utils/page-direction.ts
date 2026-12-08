/**
 * The document's direction, `ltr` or `rtl`, copied from `<html dir>` onto
 * the script tag's `.inth-host` wrapper. Rules inside a shadow root cannot
 * see `<html>`, so every rule keyed on `:root[dir='rtl']` has a twin keyed
 * on this attribute (`consent-surface`, `consent-drawer`, `SESSION_CSS`).
 */
export const PAGE_DIR_ATTRIBUTE = 'data-inth-page-dir';
