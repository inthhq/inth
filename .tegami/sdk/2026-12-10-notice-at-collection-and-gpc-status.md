---
packages:
  "group:sdk": patch
---

### Render Notice at Collection and GPC signal status beside `PrivacyChoicesLink`

`PrivacyChoicesLink` (and `createPrivacyChoicesLink` in `@inth/sdk`) now renders the policy's **Notice at Collection** link and signal-status line (such as **Opt-Out Request Honored** under Global Privacy Control) beside the button when the active policy requires them, without re-introducing an auto-injected floating bar. The Notice at Collection link mounts the `noticeAtCollection` carrier so seeing it in the footer delivers the notice and lets opt-out categories run without an extra OK banner.

Each web SDK also exports a standalone `NoticeAtCollectionLink` component (`<inth-notice-at-collection-link>` in Angular, `createNoticeAtCollectionLink` in `@inth/sdk`) for sites that want to place the Notice at Collection link separately.
