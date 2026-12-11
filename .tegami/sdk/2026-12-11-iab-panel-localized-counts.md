---
packages:
  "group:sdk": patch
---

### Translate IAB retention periods and purpose counts

React and Solid now show how long a vendor keeps data in the visitor's language. For example, Vietnamese visitors see "Lưu giữ: 32 ngày" for a 32-day retention period.

React, Solid, Vue and Svelte also translate the purpose and partner counts below each stack name. All 53 language packs include `purposeCount`, `retainedDays`, `partnerSingular` and `partnerPlural`. You can override these messages in your translations.
