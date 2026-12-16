---
description: Diagnose Rust consent and sign-in errors and decide when to retry an Inth request.
---

# Handle a failed Inth call in Rust

Use the error kind and API code to decide whether to fix configuration, stop linking a device or retry a job.

Keep the event unsent when a consent check fails. Log the error's `Display` text or `kind()`. Keep the secret key, tokens, IDs, query strings and raw server values out of logs. Treat `request_id()` and `api_code()` as untrusted values.

## Check setup and input

| Exact error text | Fix |
| --- | --- |
| `Inth Configuration error: set INTH_PROJECT_URL` | Set the HTTPS project URL on the worker process, then restart it. |
| `Inth Configuration error: set INTH_SECRET_KEY` | Load your server secret before calling `Client::from_env()`. |
| `Inth Configuration error: set INTH_SECRET_KEY to a valid server secret` | Replace the empty or malformed value in the server's secret store. |
| `Inth InvalidInput error: supply a lower-case host name or app ID of up to 253 characters` | Pass `shop.example.com` instead of `https://shop.example.com/cart`. Don't widen a failed check to `Scope::all_properties()`. |
| `Inth Unauthorized error (HTTP 401): check the project URL and secret key` | Confirm the worker uses the key for this project. Replace a revoked key and repeat the check once. |
| `Inth Forbidden error (HTTP 403): the key lacks permission for this operation` | Use a key with permission for this operation. Retrying the same key won't help. |

## `Choice::Unspecified`

The check succeeded, but the category has no current answer. The user may never have answered, or a grant may have expired. Check the [device link](identity.md), original property and category spelling. Use the exact project key for `Category::Custom`. Record a fresh choice in a test project and repeat the same check. Never infer permission from `consent.sync`.

## `identity_tokens_disabled`

`create_identity_token` returns HTTP 404 with `ErrorKind::NotFound` when the project has identity tokens disabled. Let sign-in complete without a token. Use a [direct link](identity.md#link-a-trusted-subject-from-your-server) only if you already have a trusted subject ID. Otherwise, check the project's token setting before trying again. A missing token leaves the device unlinked by this flow.

## `subject_conflict`

`identify` returns HTTP 409 with `ErrorKind::Conflict` when this device subject can no longer record choices. Stop reusing that subject ID. Let the device SDK supply a new one and attempt a link only after you receive it. Store the canonical UUID on success.

## `identity_conflict`

`identify` returns HTTP 409 with `ErrorKind::Conflict` when this account can no longer record choices. Stop linking or recording for the account. Changing the subject ID won't resolve the account conflict. Verify that your worker stops submitting requests for the affected account.

## `Inth UnexpectedResponse error (HTTP 200): expected valid categories, optOut and sync for the consent check`

The server returned HTTP 200, but the client couldn't validate the answer. Check whether a proxy removed a required field or changed a boolean to null. The response must contain `categories`, `optOut` and `sync`. The field `optOut` can be null. An older snapshot can omit `sync.optIn`. Correct the response before retrying. The client also rejects redirects, incomplete successes and bodies over 1 MiB.

## Retry a transient failure

If your queue schedules retries, disable the client's automatic retries. In `src/client.rs`, pass the project URL and key from your server configuration.

```rust
use inth::{Client, Error};
use std::time::Duration;

pub fn worker_client(url: &str, key: &str) -> Result<Client, Error> {
    Client::builder(url, key)
        .timeout(Duration::from_secs(2))
        .max_retries(0)
        .build()
}
```

Check `error.is_retryable()` and wait at least `error.retry_after()` when present. If the wait exceeds the job deadline, leave the event unsent. Every new attempt needs a fresh consent check.

By default, the client allows two retries in a single 10-second budget. It retries transient network errors and HTTP 408, 429, 500, 502, 503 and 504. It returns the failure when a wait exceeds five seconds or would use up the remaining budget. An edge challenge ends the call without an automatic retry.
