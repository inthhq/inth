---
packages:
  "group:sdk": patch
---

### Drive banner categories from script `category` for non-necessary scripts and add remote category options for Google Tag and HubSpot

- Updated `canonicalChoicePurposes` and `manifest-runtime` so built-in vendor `consentMapping` tables do not pull unrequested categories (such as `functionality` and `experience`) into category-only preference panels when a script already declares its own optional `category` (including `gtag`, `hubspot`, `microsoft-clarity`, and `googleTagManager` in `after-consent` mode), while keeping `googleTagManager` as a `necessary` script in `always` mode and still sending explicit denied signals for every unasked vendor category.
- **Behavior note for mixed Google Tags:** sites using `gtag({ category: 'analytics' })` that also rely on Google Ads signals (`ad_storage`, `ad_user_data`, `ad_personalization`) should switch `category` to `{ or: ['analytics', 'marketing'] }` (or `'analytics-and-marketing'` in the Dashboard Script Registry) or declare `marketing` via `consentCategories` / another script so visitors can grant ad storage.
- Added `'analytics-and-marketing'` to remote `gtag` `category` (`analytics`, `marketing`, `analytics-and-marketing`), widened `GtagOptions['category']` to `HasCondition<AllConsentNames>`, and exposed `category` (`marketing`, `analytics`, `analytics-and-marketing`, `functionality`) on remote `hubspot`.
