---
packages:
  "@inth/react-native": patch
---

### iOS: A changed vendor list asks the person again

On iOS, a saved TCF decision stayed in force when the vendor list changed. A vendor that was removed lost its signals, but a vendor that was added, a purpose that moved to another legal basis, or a new TCF policy version did not ask the person again. The Android core already asked again.

The Swift core now does what the Kotlin core does. It stores, with each saved TC String, a hash of the vendor list it was decided against, without `vendorListVersion` and `lastUpdated`. When the list it holds discloses something else, it drops the TCF decision, clears the TC String from the storage bus, and the snapshot asks for a new choice (`choice`, `policyChanged`). A list that is published again with the same disclosures keeps the decision. Both cores compute the same hash for the same list.

A decision saved by an earlier version has no stored hash, so the person is asked once after the update, as on Android.
