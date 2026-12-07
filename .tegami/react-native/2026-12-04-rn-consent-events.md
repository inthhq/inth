---
packages:
  "@inth/react-native": patch
---

### React Native: hear consent events with `useConsentEvents`

`useConsentEvents({ onChoiceRecorded, onSurfaceShown, onPermissionsChanged })` hears the three events the web SDK sends, with web's payloads, from the native core on iOS and Android. The consent client has `onChoiceRecorded`, `onSurfaceShown` and `onPermissionsChanged` for code outside React. The snapshot now carries `surfaceShownAt`, when the banner was first shown.
