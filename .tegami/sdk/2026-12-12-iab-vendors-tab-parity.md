---
packages:
  "group:sdk": patch
---

### The IAB Vendors tab looks and works the same in React, Solid and Angular

The Vendors tab of the IAB preferences now explains each group of partners in React and Solid, as Angular already did. Under "IAB Registered Vendors", a short note says these partners are registered with the IAB Transparency & Consent Framework. "Custom Partners" and "Google Ad Tech Providers" get their own notes. The notes use the `iabVendorsNotice`, `customVendorsNotice` and `adTechProvidersNotice` translations, so they follow the active language.

Angular's Vendors tab now matches React's:

- The count beside the search field reads `4/4`, not `4 of 4 vendors`.
- A vendor row lists its consent purposes and its legitimate-interest purposes in separate sections, and shows retention, data categories, special purposes and features in React's order.
- A vendor that claims legitimate interest has a switch to object, labelled "Right to object" or "Objected", in place of the Object button.
- Rows carry the `iab-vendor-<id>` and `iab-ad-tech-provider-<id>` test IDs. Element IDs are `vendor-<id>` and `ad-tech-provider-<id>`, as in React. A custom partner that shares an IAB vendor's ID gets `vendor-custom-<id>`.
