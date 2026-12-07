---
packages:
  "@inth/react-native": patch
---

### iOS and Android: an opt-out no longer erases the stored IAB TCF consent

On the native cores, a "Do not sell or share" opt-out, its lift, or a GPC signal sent its command without the device's stored adapter records. The engine drops a scope's adapter records when its decisions change under a command that carries none, so the stored TCF record and its TC string were lost, along with the IAB consent unrelated to the opt-out.

The Swift and Kotlin cores now carry the stored records the way the web SDK does:

- An opt-out and a GPC signal carry the stored `iab-tcf` record. Other adapter records, such as `iab-gpp` and `google-consent-mode`, are dropped, because their readers do not narrow them against the opt-out.
- A lift, in one step or two, carries every stored adapter record.

On Android, adapter records passed in `PressOptions` or `ConfirmOptions` still take precedence over the stored ones.
