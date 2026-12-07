---
packages:
  "@inth/react-native": patch
---

### Android: GPP sends the visitor's US state section

With GPP on, the Android core now picks the GPP section the way the web SDK does:

- A US visitor gets their state's section (`usca`, `usva`, `usco` and the other 13 states web encodes) instead of US National. A visitor whose state has no section, or whose region is unknown, gets US National, or nothing with `usFallback = GppUsFallback.NONE`. `usApproach = GppUsApproach.NATIONAL` sends US National to every US visitor.
- A policy needs an `iab-gpp` adapter to get a GPP string. A visitor outside the US no longer gets US National because the adapter is there.
- An IAB TCF policy gets the TCF EU section only. With `tcf = false` it gets no section, never TCF EU and US National together.
- The sale, sharing and targeted advertising opt-outs follow the policy's rights and gates, as on web.

`GppOptions` has two new fields, `usApproach` and `usFallback`, named after the web options.
