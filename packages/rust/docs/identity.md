---
description: Link a signed-in account to a browser or app with a trusted subject ID or an Inth identity token in Rust.
---

# Link a device at sign-in

Link a laptop and a phone to the same account so a withdrawal on the phone reaches your Rust worker.

## Choose how to link the device

Start with a [configured client](../README.md) and a server session you've already verified. Build the `ExternalId` from the account in that session. Never accept an account ID from a sign-in request body as proof of identity.

| What your server knows | What to do |
| --- | --- |
| You have a trusted subject ID from the device SDK. | [Link the subject directly](#link-a-trusted-subject-from-your-server). |
| The device manages its own subject ID. | [Issue an identity token](#issue-a-token-for-the-device). |
| The user is signed out. | Skip both calls and clear the device's signed-in identity. |

Both examples use `workos` as the identity provider. Use your own provider consistently or omit `.with_provider("workos")?` when your accounts don't have one.

## Link a trusted subject from your server

Call `identify` when the user signs in. In `src/link.rs`, keep the device's `SubjectId` separate from the user's `ExternalId`.

```rust
use inth::{Client, Error, ExternalId, Identity, SubjectId};

pub async fn link_device(
    client: &Client,
    session_account_id: &str,
    trusted_subject_id: &str,
) -> Result<SubjectId, Error> {
    let account = ExternalId::new(session_account_id)?;
    let device = SubjectId::new(trusted_subject_id)?;
    let identity = Identity::new(&account).with_provider("workos")?;
    let link = client.identify(&device, identity).await?;
    Ok(link.subject_id)
}
```

Save the returned UUID for this device. Inth can replace a legacy subject ID with its canonical UUID. Repeating the same link is safe.

If the call fails, let sign-in finish and [handle the link error](errors.md) separately. If the subject ID is missing, skip the direct link. Don't invent an ID or decode a consent cookie to guess it.

## Issue a token for the device

Mint a fresh token when a browser or mobile app needs to link itself. The example below uses Axum for the session response. Install the response dependencies in your service.

```sh
cargo add axum@0.8 serde_json@1
```

Call this helper in `src/session.rs` only after sign-in succeeds. Return the response over HTTPS to the device that owns the session.

```rust
use axum::{
    Json,
    http::header::CACHE_CONTROL,
    response::{IntoResponse, Response},
};
use inth::{Client, Error, ExternalId, Identity};
use serde_json::json;

pub async fn device_session(client: &Client, session_account_id: &str) -> Result<Response, Error> {
    let account = ExternalId::new(session_account_id)?;
    let identity = Identity::new(&account).with_provider("workos")?;
    let token = client.create_identity_token(identity).await?;
    let mut user = json!({
        "externalId": account.as_str(),
        "identityToken": token.expose_token()
    });
    if let Some(provider) = identity.provider() {
        user["identityProvider"] = json!(provider);
    }
    Ok((
        [(CACHE_CONTROL, "private, no-store")],
        Json(json!({ "user": user })),
    )
        .into_response())
}
```

Pass `user` to the device's Inth SDK. The device completes the link when it presents the token with the same account and provider. Never log the token or send the project key to the device.

When the token expires, verify the current session again and mint a replacement. If minting fails, let sign-in finish without a link. The [complete session handler](../examples/offline/session.rs) shows what to return for a signed-out user or a project with [identity tokens disabled](errors.md#identity_tokens_disabled).

## Verify a withdrawal across devices

1. In a test project, sign in as `account-7` on a laptop and a phone. Complete the link on each device.
2. Allow analytics on `shop.example.com` from the laptop. Run the [worker](../README.md) for `view` and confirm one delivery.
3. Queue `checkout` for the same account and property. Pause delivery, refuse analytics on the phone for `shop.example.com` and wait for the save to finish.
4. Resume the worker. Expect `Choice::Denied` and one delivery in total. If you get `Choice::Unspecified`, [check the account link and property](errors.md#choiceunspecified).

The local example scripts the two answers. A test project also verifies that the second device redeemed its token and saved the withdrawal.
