---
packages:
  "@inth/nitro-ui": patch
---

### Offset full-page close button by safe-area top and right insets

`ConsentBanner` now passes `safeArea.top` and `safeArea.right` offsets to `ConsentBannerClose` on the full-page surface (`top: safeArea.top + theme.spacing.xs`, `right: safeArea.right + theme.spacing.xs`), clearing the status bar, Dynamic Island/notch, and landscape side insets whenever safe-area insets are provided by the host or measured (zero fallback insets remain at `theme.spacing.xs`), while keeping card close-button offsets unchanged.
