---
packages:
  "group:sdk": patch
---

### Privacy links show the right's title and the opt-out icon everywhere

A right's privacy link now reads the right's own title, such as "Do Not Sell or Share My Personal Information", instead of "Your Privacy Choices". Every privacy link (`PrivacyChoicesLink`, `ConsentDialogLink` with `right="opt-out"`, and the persistent right links) shows the California Privacy Protection Agency opt-out icon in every region, not only in California. The icon now comes after the link text on every link; `PrivacyChoicesLink` and `ConsentDialogLink` used to put it first. Buttons in the banner and rows in the dialog are unchanged.
