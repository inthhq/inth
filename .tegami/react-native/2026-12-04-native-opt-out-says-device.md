---
packages:
  "@inth/react-native": patch
---

### iOS and Android: the opt-out confirmation says "this device"

The opt-out receipt in apps now reads "You're opted out on this device." in every built-in language, instead of web's "on this browser". The rights and account variants change the same way. Web keeps its wording.

On Android, "You haven't opted out" and the "Opt back in?" sentence also say "this device". A category that Global Privacy Control holds off shows the translated note iOS already shows, in place of an English sentence about your browser. The receipt, its status line and that note now follow the session's language, as on iOS, instead of always reading in English.

Renamed: `ConsentCopy.optOutReceiptBrowser` and `optOutReceiptBrowserWithRights` are now `optOutReceiptDevice` and `optOutReceiptDeviceWithRights`. On Android, `OptOutCopy.receiptBrowser` and `receiptBrowserWithRights` are now `receiptDevice` and `receiptDeviceWithRights`.
