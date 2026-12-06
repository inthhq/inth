---
packages:
  "group:sdk": patch
---

### The California opt-out icon shows only where a right asks for it

`PrivacyChoicesLink` and the persistent right links on the web showed the California Privacy Protection Agency opt-out icon in every region. They now show it only when a right in the visitor's policy sets `icon: 'ca-privacy-options'`. Of the stock policies, only California's sets it, so a stock policy for the EU, the UK or another US state shows no icon.

`PrivacyChoicesLink` reads the title of the right that asks for the icon. When no right asks for it, the link reads the title of the policy's only persistent right, such as "Your Opt-Out Rights", or of its only right when none is persistent. Otherwise it reads "Your Privacy Choices", or the policy's own wording for that label.
