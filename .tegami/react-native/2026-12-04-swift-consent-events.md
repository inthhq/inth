---
packages:
  "@inth/react-native": patch
---

### Swift: the core reports choices, banner impressions and permission changes

`ConsentCore.eventStream` now sends the three events the web SDK sends to `onChoiceRecorded`, `onSurfaceShown` and `onPermissionsChanged`, with the same payload keys:

- `.surfaceShown` when the banner is owed on a ready session for the first time since the core started. `snapshot().surfaceShownAt.banner` holds the same time.
- `.choiceRecorded` after an accept, reject, save or close that decides at least one optional category, with `confirmed`, `actionAt`, `uiSource`, `consentAction`, `timeToDecisionMs` and `experiment`. An opt-out or an acknowledgement sends none.
- `.permissionsChanged` when `effectivePermissions` changes, with the `previous` permissions.

The dialog's impression is not reported yet. The React Native bridge does not forward these events yet.
