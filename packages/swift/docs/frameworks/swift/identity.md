---
title: Identity and reset
description: Link app accounts with identify(), withdraw consent, and reset
  local choices in Swift apps.
group: frameworks
---

Account identity, consent state, and OS tracking permission have separate lifetimes. Always update consent through the native engine so stored decisions, platform signals, and the delivery queue stay in sync.

## Link an app account

To sync consent two-way between mobile and web for a signed-in user, mint a short-lived `identityToken` on your backend with `@inth/node` (`inth.users.createIdentityToken({ externalId, identityProvider })`) and pass it to `identify(...)` alongside `externalId` (and optional `identityProvider`, such as `'workos'` or `'clerk'`).

Calling `identify(...)` **without** `identityToken` only tags `externalId` locally on the device and does **not** sync known-person consent state with the Inth backend. Never persist `identityToken` on disk. Fetch a fresh token during cold-start session boot and configure `onIdentityTokenExpired` so the SDK can refresh an expired token once on HTTP 401 (`identity_token_invalid`).

Call `identify(KernelUser(externalId: userId, identityProvider: "workos"), identityToken: token)` once the user signs in (or when restoring a signed-in session on cold start) and `logout()` when they sign out, then recheck native gates before resuming optional collection.

```swift
// Cold-start signed-in boot: fetch a fresh token alongside your session.
let session = try await api.fetchSession()
Inth.current?.identify(
    KernelUser(externalId: session.userId, identityProvider: "workos"),
    identityToken: session.inthIdentityToken
)
```

Supply `onIdentityTokenExpired` on `InthAppleConfiguration` (or via `Inth.setOnIdentityTokenExpired`) so a 401 refreshes the token once and retries automatically:

```swift
let config = InthAppleConfiguration(
    projectURL: "https://your-project.inth.app",
    onIdentityTokenExpired: { try await api.refreshInthIdentityToken() }
)
try InthApple.install(config)
```

The Inth subject identifies the consent record; an external ID links that subject to an app account. Calling `logout()` detaches the account without creating a new subject or deleting backend audit records. Category receipts stay with the subject, while IAB identity transitions retire existing authority and keep required withdrawal obligations. See [Cross-domain consent](https://inth.com/docs/sdk/guides/cross-domain-consent) for the server token-minting endpoint and how mobile and web consent combine.

## Withdraw optional consent

Record an explicit refusal or withdrawal with the `.necessary` commit intent. Check the commit status before confirming the save. Stock presenters keep drafts open if storage refuses a write.

Withdrawal applies locally immediately, even offline, and queues delivery to Inth. Never delete app storage, clear the queue, or edit IAB keys directly instead of recording a withdrawal.

## Reset to a new prompt

Reset clears local consent authority so policy resolves again and the app can re-prompt. It preserves the subject and configuration and does not mean reject-all, account erasure, or backend deletion.

Call `reset()` on the installed `ConsentCore`.

Reset preserves pending IAB withdrawal obligations. If storage refuses a reset, surface the error and keep optional collection off.

## Handle deletion separately

Implement account deletion and backend erasure in your app and server workflows; `reset()` does not delete remote records.

On iOS, Keychain items can persist after uninstalling the app, so uninstalling is not a reliable reset.
