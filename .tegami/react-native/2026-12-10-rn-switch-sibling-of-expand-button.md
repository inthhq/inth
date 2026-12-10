---
packages:
  "@inth/react-native": patch
---

### Make category and IAB row switches siblings of the expand button for VoiceOver

In `ConsentCategoryRow`, `ConsentIabPurposeRow`, `ConsentIabStackRow`, and `ConsentIabVendorRow`, the row's `<ConsentSwitch>` is now rendered as a sibling of the expand `Pressable` inside a horizontal `View` instead of nested inside the button, so iOS VoiceOver can focus and toggle every switch independently of expanding the row.
