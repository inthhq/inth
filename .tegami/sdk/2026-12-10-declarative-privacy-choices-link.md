---
packages:
  "group:sdk": patch
---

### Region-aware privacy links on plain HTML sites with `data-inth-privacy-choices`

Script-tag and plain HTML sites can now get the same region-aware footer link that `PrivacyChoicesLink` gives framework apps. Add `data-inth-privacy-choices` to a link or button:

```html
<a href="#inth-preferences" data-inth-privacy-choices>Your Privacy Choices</a>
```

Once the visitor's policy resolves, Inth updates the element in place and keeps its tag and CSS classes:

- Under California and other US opt-out policies, the label changes to the opt-out right, such as **Do Not Sell or Share My Personal Information**, with the CPPA opt-out icon. A click records the opt-out without opening the dialog and shows **Request honored** beside the link.
- Everywhere else, the link reads **Your Privacy Choices** in the visitor's language, shows the choicemark, and opens the preference dialog.
- The link hides while an external consent source owns consent.

Add `data-inth-no-style` to style the icon from your own CSS. Links added after page load update too. `inth.js` loads the extra code only when the page has one of these links.

`@inth/sdk`, `@inth/sdk/hosted` and `@inth/sdk/headless` export the attribute name as `PRIVACY_CHOICES_ATTRIBUTE`.
