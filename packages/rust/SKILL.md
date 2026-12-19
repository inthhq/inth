---
name: inth-rust
description: Add Inth consent checks and device linking to a Tokio service using the installed Rust crate.
---

# Integrate Inth into a Rust service

Make the service check current consent before it sends an opt-in analytics event.

## Locate the service and its dependency

1. Read the installed [guide index](AGENTS.md). If `inth` isn't installed, add it with `cargo add inth`. Use a path dependency only when you were given a local crate directory to test.
2. Trace the authenticated account ID from the verified session to the queue. Find the original site or app on the job and the call that sends the event.
3. Stop and report any missing source of identity or property. Stop if the service doesn't run on Tokio. Don't invent IDs, add a second runtime or widen the scope to make the example work.

## Check the job before delivery

- ALWAYS build `Client::from_env()?` once at startup or use `Client::new(url, key)` with both explicit values. Clone it to share the HTTP pool.
- ALWAYS construct `ExternalId` from the authenticated account. Use `SubjectId` only for the device. The two IDs address different records.
- ALWAYS call `client.check_consent(&account, Scope::property(property)?).await?` at delivery and on every retry. A queued grant can expire.
- NEVER replace a missing property with `Scope::all_properties()`. That could count a grant from another site.
- NEVER send an opt-in analytics event unless `consent.category(Category::Analytics) == Choice::Granted`. Skip `Denied` and `Unspecified`. Propagate `Err` separately so a failed check cannot look like a refusal.
- NEVER derive a grant from `consent.sync`. Inth resolves the effective choices. For custom categories use `Category::Custom(key)` with the project's exact key.

Follow the [worker](examples/offline/worker.rs). Keep the [scripted server](examples/offline/project.rs) in tests only.

## Link the device when the user signs in

Follow the [sign-in guide](docs/identity.md) for the flow the service uses. For `identify`, save the canonical subject UUID. For `create_identity_token`, pass the same optional provider on the server and device. Minting succeeds before the device completes the link.

- ALWAYS return a token only to the signed-in device with `Cache-Control: private, no-store`. A shared cache could give the credential to another user.
- NEVER put the project key in client code or job payloads. Never print credentials, account IDs or raw URLs. The consent check carries the account ID in its query string.

## Stop on permanent errors

| Call | Exact API code or error | Use instead |
| --- | --- | --- |
| `Scope::property` | `Inth InvalidInput error: supply a lower-case host name or app ID of up to 253 characters` | Use the original host or app ID without a scheme, port or path. |
| `create_identity_token` | `identity_tokens_disabled` | Let sign-in finish without a token. Check project settings. |
| `identify` | `subject_conflict` | Stop using that device ID. Let the device SDK supply a new one. |
| `identify` | `identity_conflict` | Stop recording for the account. Don't try a different subject. |

For [transient failures](docs/errors.md), respect `retry_after()` and the remaining job deadline. Use `max_retries(0)` if the queue owns retries.

## Verify the integration

Run the service's focused tests with local HTTP responses. Deliver `view` once, queue `checkout`, withdraw consent and confirm the destination still contains only `view`. Test a missing answer, malformed success and outage. Each must leave the count at one.

For sign-in changes, verify a signed-out session never mints a token and no response includes the project key. Report the files changed, delivery counts, commands run and which checks used fixtures or an Inth project.
