---
packages:
  "group:sdk": patch
---

### Disable banner entry animation on fast loads and center switch thumbs under host button CSS

- `PromptSurface` now wires up `useLateEntry()` and marks fast initial loads (hydrating within 100 ms of first contentful paint or taking over from an SSR static banner) with `data-entry="immediate"`, while late client mounts and reopened preferences use `data-entry="late"`. `consent-surface.module.css` suppresses entrance animations (`.scrim`, `.shell`, `.tag`) only when `data-entry="immediate"` is set, eliminating the SSR/fast-load flash while preserving `.card` Customize grow animations and leaving adapters that omit `data-entry` unchanged.
- Category switches in `consent-dialog.module.css` (and `switch.module.css`) protect `padding: 0` against unlayered host `button { padding }` rules and vertically center `.switch::after` with `top: 50%; transform: translateY(-50%)`, keeping the thumb centered inside the 36x20 track.
