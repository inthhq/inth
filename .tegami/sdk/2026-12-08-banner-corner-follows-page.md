---
packages:
  "group:sdk": patch
---

### Keep the banner in the page's corner when its language is right to left

An Arabic or Hebrew banner on a left-to-right page no longer jumps from bottom left to bottom right. The `start` and `end` corners of the Card and Drawer, the Drawer's slide and border, and the required privacy links now follow the `dir` attribute on `<html>`, not the `dir` the banner sets for its language. Text and controls inside the banner still flow right to left. On a page with `<html dir="rtl">`, the `start` Card still sits bottom right.

The banner reads only `<html dir>`. The `dir` of the element it mounts in, such as the script tag's `ui.mountTarget`, and a `direction` set only in CSS no longer move it. This applies to every web adapter, with server rendering, in browsers without `:dir()` support, and in the script tag's shadow root, which follows changes to `<html dir>`.
