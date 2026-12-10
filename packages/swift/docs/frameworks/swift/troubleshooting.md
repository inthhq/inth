---
title: Troubleshooting
description: Fix missing native consent screens, protected storage errors,
  failed saves, and IAB setup issues in Swift apps.
group: frameworks
---

Diagnose native installation, policy, protected storage, presenter, and IAB issues in Swift apps. Keep optional collection disabled while consent is unavailable.

## Consent screen never appears

**Cause.** Either `policyPending` is `true`, a choice is already stored, the matched policy requires no prompt (or is notice-only), or the presenter was attached to a different core or unmounted host view.

**Fix.** Check that the installed core is ready and `policyPending` is `false`. If policy is pending, inspect `/v1/consent/init` against your exact HTTPS Inth project URL and selected country and language. Confirm you passed the same core instance to the presenter and mounted its view in the active host. Use Privacy settings to reopen saved preferences.

**Confirm.** Reset consent or test on a fresh install in an opt-in region and verify the prompt presents.

## `protectedStorageUnavailable` on installation

**Cause.** The Apple installer probes Keychain before installing the core. Protected data is not yet available (for example before first unlock or while backgrounded), or an unsigned simulator build cannot access Keychain.

**Fix.** Retry installation after protected data becomes available or the app becomes active, and enable working signing on simulator builds. Do not switch to memory or plaintext stores in production; those are development-only tools.

**Confirm.** Launch on a signed simulator or device and confirm `InthApple.install` succeeds without throwing.

## Save fails or preferences stay open

**Cause.** A commit operation can refuse a save and return a failure reason while leaving the draft open.

| Reason                           | Fix                                                      |
| -------------------------------- | -------------------------------------------------------- |
| `policy-pending`                 | Resolve policy before granting optional consent          |
| `queue-write-failed`             | Recover durable storage; do not confirm a save           |
| `concurrent-change`              | Reload current state and ask the visitor to review again |
| Missing or stale IAB disclosures | Refresh the authoritative GVL and provider data          |

A network failure after a durable local save is a delivery issue, not a save failure. It never restores an earlier permission or drops a withdrawal.

**Confirm.** Fix the reported cause, retry the save action, and verify the commit succeeds and closes the dialog.

## Ad SDK starts before consent

**Cause.** The vendor SDK starts automatically through an app-delegate hook, a build plugin, or an auto-collection flag before Inth installs.

**Fix.** Disable optional auto-start in the vendor SDK, install Inth before initializing vendors, and retain a native gate subscription so later withdrawals reconfigure or stop collection.

**Confirm.** Inspect startup logs and proxy traffic on a fresh install and verify zero optional vendor requests occur before consent.

## Categories work, but IAB choices fail to save

**Cause.** The matched policy is not an IAB policy, or native CMP and publisher configuration was not installed before creating the first engine. Category scope and vendor filtering alone do not enable IAB.

**Fix.** Configure an IAB policy in Inth and install native CMP settings before startup; see [IAB and ads](./iab.md).

**Confirm.** Save an IAB choice and rerun the relevant checks in [Verify consent](./verify.md).

## Google serves limited ads or reports missing consent

**Cause.** Google Mobile Ads or Firebase sees missing consent. The TC String has no Purpose 1 consent or no consent for Google (vendor `755`), the IAB policy lists no Additional Consent providers, Firebase defaults grant consent before Inth starts, or a second CMP such as Google's UMP SDK overwrites the `IABTCF_` keys.

**Fix.** Follow [Fix common Google consent problems](https://inth.com/docs/sdk/integrations/google-requirements#fix-common-google-consent-problems). Set the Firebase default consent keys to `false`, and remove other CMPs from the app.

**Confirm.** Ad Inspector shows the TC String and AC string Inth saved, and Firebase logs show denied types before a choice. See Check Google signals in your platform's Verify consent page.

## A release build does not install against a sandbox project

A project created by `npx @inth/cli init` without an account is a 72-hour temporary sandbox (`sandbox-…-inth-sandbox.inth.app`). A debug build installs against it and logs its expiry. A release build throws `unclaimedSandboxInReleaseBuild` at install, because the sandbox stops answering when it expires. Run `npx @inth/cli login` to claim the project, then update `projectURL` to the claimed URL.

For a TestFlight or preview release build against a sandbox, set `configuration.allowUnclaimedSandbox = true`. `core.unclaimed` holds the expiry reported by `/v1/consent/init`.
