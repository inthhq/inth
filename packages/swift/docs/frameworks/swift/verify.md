---
title: Verify consent
description: Verify native startup gates, consent flows, offline persistence,
  withdrawal, IAB signals, and accessibility on real Swift builds.
group: frameworks
---

Run these checks on your release app binary connected to your Inth project. Inspect native logs and real network traffic rather than relying on the prompt UI alone.

## Check the first consent journey

Test in a region whose policy requires optional consent using a fresh install or the engine's reset command.

| Action                     | Expected result                                                                |
| -------------------------- | ------------------------------------------------------------------------------ |
| Launch before any choice   | Prompt appears; optional SDKs stay off until policy and permission allow them. |
| Reject all                 | Prompt closes; optional collection stays off.                                  |
| Stop and relaunch          | Refusal persists and the prompt stays closed.                                  |
| Open Privacy settings      | Controls match the saved refusal.                                              |
| Enable analytics and save  | Analytics gate opens and the SDK initializes once.                             |
| Disable analytics and save | The vendor's stop or reconfiguration API runs and optional collection stops.   |

For IAB TCF, tap **Accept all**, relaunch, and open **Privacy settings**. Tap **Reject all** without a separate Save. Verify that the TC String changes and that purpose and vendor consent switches remain off when you reopen settings.

## Check failures and recovery

1. Launch a fresh install offline. Confirm the app stays usable, no prompt appears, and optional gates remain closed.
2. Reconnect and confirm the prompt appears.
3. Reject offline, terminate the app, and relaunch offline. Confirm the refusal persists.
4. Reconnect and verify the queued record reaches your Inth project with a matching receipt.
5. Make protected storage unavailable. Confirm saving fails visibly, the draft stays open, and no confirmation appears, then recover storage and retry.

To test without network, see [Offline consent](./offline.md). Test account linking and reset with [Identity and reset](./identity.md). Verify protected-data availability and ATT against the real OS permission alert.

## Check IAB integrations

For apps using [IAB](./iab.md), compare purpose, vendor, legitimate-interest, special-feature, and Additional Consent selections against decoded TC Strings and typed platform storage across granular saves, accept-all, reject-all, withdrawal, publisher restrictions, expiry, and restarts.

Verify your exact ad and mediation SDK versions actually read the signals and change network behavior; a valid TC String alone does not confirm SDK compliance.

## Check Google signals

If your app uses [Firebase Analytics](../../integrations/firebase-analytics.md) or [AdMob](../../integrations/admob.md), check what Google's SDKs received from Inth. Use a test device and Google's own tools. [Google requirements](https://inth.com/docs/sdk/integrations/google-requirements) explains what Google expects.

### Check Firebase consent on iOS

1. In Xcode, edit the scheme and add `-FIRAnalyticsVerboseLoggingEnabled` under **Arguments Passed On Launch**, as Firebase's [event logging guide](https://firebase.google.com/docs/analytics/events?platform=ios) shows.
2. Launch with no saved choice. In the Xcode debug console, find the lines for `ad_storage`, `analytics_storage`, `ad_user_data` and `ad_personalization`. Google's [consent guide](https://developers.google.com/tag-platform/security/guides/app-consent?platform=ios) shows the format, such as `ad_storage is granted.` All four are denied before a choice.
3. Grant `analytics` only. `analytics_storage` becomes granted and the three ad types stay denied.
4. Grant `marketing`. `ad_storage`, `ad_user_data` and `ad_personalization` become granted. Withdraw it and confirm they return to denied.
5. To see events arrive in the Firebase console, add `-FIRDebugEnabled` and open [DebugView](https://firebase.google.com/docs/analytics/debugview). Debug mode stays on until you launch with `-FIRDebugDisabled`.

### Check Google Mobile Ads with Ad Inspector

Google Mobile Ads Ad Inspector shows the privacy signals sent with each ad request. It "launches only on *test devices*" ([iOS](https://developers.google.com/admob/ios/ad-inspector), [Android](https://developers.google.com/admob/android/ad-inspector)). Open it with the gesture you chose in the AdMob UI, or from code:

```swift
MobileAds.shared.presentAdInspector(from: viewController) { error in
    // error is non-nil if Ad Inspector closed because of an error.
}
```

Then follow Google's guide to troubleshoot privacy settings on [iOS](https://developers.google.com/admob/ios/ad-inspector/troubleshoot-privacy-settings) or [Android](https://developers.google.com/admob/android/ad-inspector/troubleshoot-privacy-settings):

1. Tap a request in **SDK request log**, then select **Privacy signals**. Compare `IABTCF_gdprApplies`, `IABTCF_TCString` and `IABTCF_AddtlConsent` with the values Inth saved.
2. Open the **Privacy** tab. It shows the name and ID of the CMP that wrote the TC String.
3. Look for partners marked **Missing**: an ad partner configured in mediation, but not in the TC or AC string. Add them to your IAB policy or remove them from mediation.
4. Reject all and load a new ad. The TC String in the next request shows no Purpose 1 consent, and Google serves limited ads.

## Check accessibility and layout

Walk through the first layer, preferences, partner details, error states, and withdrawal path with VoiceOver. Confirm focus enters the presentation and returns to the opening control on dismissal.

Test at the largest dynamic type setting, in dark mode, in every supported reading direction, and across compact, wide, and foldable windows. Confirm Accept and Reject receive equal prominence and every control stays readable and reachable.

## Record what passed

Log the app and SDK versions, git commit, binary hash, signing identity, Inth policy version, device model, and OS version alongside your results. Keep simulator, physical-device, and cloud-build results separate, and verify clean installs across your minimum and current supported OS versions.

See [Availability](./availability.md) for certification requirements and release scope.
