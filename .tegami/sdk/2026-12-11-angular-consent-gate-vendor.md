---
packages:
  "group:sdk": patch
---

### Require both grants for an Angular consent gate with a vendor

A visitor who allowed a vendor for analytics could see content gated on marketing even after refusing marketing. Angular now waits for the same consent state to allow both the category and the vendor. Withdrawing either grant removes the content.
