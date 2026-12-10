---
title: Offline consent
description: Persist consent choices offline in Swift apps, see what a fresh
  install does before its first network connection, and deliver queued records
  on reconnect.
group: frameworks
---

Persist consent choices locally before network delivery. Policy comes from your Inth project and is cached on the device after the first answer.

## Where policy comes from

The SDK fetches policy from your Inth project (`/v1/consent/init`) and keeps the last answer on the device. A later launch without network uses that cached answer, so the prompt, saved choices and gates keep working offline.

A fresh installation that has never reached your project has no policy yet. Until the first answer arrives, `policyPending` is true, no prompt shows, and every optional category stays denied. Saved choices, rejection and withdrawal work offline, and queued records reach Inth on reconnect.

The Swift SDK does not take an in-code or bundled policy. `InthAppleConfiguration` has no `policy` or `bundledPolicy` option, and `ConsentPolicy` and `BundledPolicyResource` no longer compile: the compiler error names what to remove. Delete the policy file from Copy Bundle Resources and any Run Script phase that exported it.

See [Identity and reset](./identity.md).

## Run without sending records

Enable `dryRun` in development and CI to test prompts, storage, gates, and signals without queueing or sending records to Inth. Identity calls update local state only, and any prior queued records are dropped on the first dry-run save. The app still fetches `/v1/consent/init`.

Pass `InthAppleConfiguration(projectURL:dryRun:)` inside `#if DEBUG`. Release builds reject `dryRun` with `dryRunInReleaseBuild`. In debug builds, `dryRun` accepts any `https` URL or `http` on `localhost`, `127.0.0.1`, or `[::1]`.

## Check that it works

1. Install a fresh build and launch it offline. Confirm no prompt appears and optional SDKs stay off.
2. Reconnect and confirm the prompt appears.
3. Reject, stop the app, and relaunch offline. Confirm the refusal persists and the prompt does not return.
4. Reconnect and confirm the queued record arrives in your Inth project.
