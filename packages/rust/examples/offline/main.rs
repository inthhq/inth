//! Run with `cargo run --example offline` after fetching dependencies.

mod project;
mod session;
mod worker;

use inth::{Choice, Client, ErrorKind, ExternalId, Identity, SubjectId};
use project::Reply;
use worker::{Event, process};

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    run().await
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    // This example uses a local HTTP fixture. In an application use Client::from_env().
    let project = project::start().await?;
    let client = Client::builder(&project.url, "offline-only")
        .max_retries(0)
        .build()?;
    let account = ExternalId::new("account-7")?;
    let identity = Identity::new(&account).with_provider("workos")?;

    // A known laptop subject can be linked directly. The phone receives a token
    // in its private session response and must redeem that token on the device.
    let laptop = SubjectId::new("sub_2bVfLq8pZ3kXn")?;
    client.identify(&laptop, identity).await?;
    let session = session::session_response(&client, Some(identity)).await;
    assert_eq!(project.token_requests(), 1);
    assert_eq!(session.headers()["cache-control"], "private, no-store");

    let mut delivered = Vec::new();
    let first = Event {
        id: "view",
        account,
        property: "shop.example.com".into(),
    };
    let choice = process(&client, &first, |event| delivered.push(event.id)).await?;
    assert_eq!(choice, Choice::Granted);
    assert_eq!(delivered, ["view"]);
    println!("Granted. Sent the first event once.");

    let queued = Event {
        id: "checkout",
        ..first
    };
    // The fixture now returns the answer Inth would send after a withdrawal on the phone.
    project.answer(Reply::Withdrawn);
    let choice = process(&client.clone(), &queued, |event| delivered.push(event.id)).await?;
    assert_eq!(choice, Choice::Denied);
    assert_eq!(delivered, ["view"]);
    println!("Withdrawn before processing. Skipped the queued event.");

    project.answer(Reply::NoAnswer);
    assert_eq!(
        process(&client, &queued, |event| delivered.push(event.id)).await?,
        Choice::Unspecified
    );
    for (reply, kind) in [
        (Reply::Malformed, ErrorKind::UnexpectedResponse),
        (Reply::Unavailable, ErrorKind::Server),
    ] {
        project.answer(reply);
        let error = process(&client, &queued, |event| delivered.push(event.id))
            .await
            .unwrap_err();
        assert_eq!(error.kind(), kind);
    }
    assert_eq!(delivered, ["view"]);
    println!("No current answer, malformed reply or outage. Sent no further events.");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::to_bytes, response::Response};
    use serde_json::{Value, json};

    async fn read_session(response: Response) -> Value {
        assert_eq!(response.headers()["cache-control"], "private, no-store");
        let bytes = to_bytes(response.into_body(), 4096).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn queued_event_is_skipped_after_withdrawal() {
        run().await.unwrap();
    }

    #[tokio::test]
    async fn signed_out_sessions_never_mint_and_disabled_tokens_do_not_block_sign_in() {
        let project = project::start().await.unwrap();
        let client = Client::new(&project.url, "offline-only").unwrap();
        let signed_out = session::session_response(&client, None).await;
        assert_eq!(read_session(signed_out).await, json!({"user":null}));
        assert_eq!(project.token_requests(), 0);

        let account = ExternalId::new("account-7").unwrap();
        let user = Identity::new(&account).with_provider("workos").unwrap();
        let signed_in = session::session_response(&client, Some(user)).await;
        assert_eq!(
            read_session(signed_in).await,
            json!({"user":{
                "externalId":"account-7","identityProvider":"workos","identityToken":"offline-token"
            }})
        );
        let disabled = project::with_tokens(false).await.unwrap();
        let client = Client::new(&disabled.url, "offline-only").unwrap();
        let fallback = session::session_response(&client, Some(user)).await;
        assert_eq!(
            read_session(fallback).await,
            json!({"user":{
                "externalId":"account-7","identityProvider":"workos"
            }})
        );
        assert_eq!(disabled.token_requests(), 1);
    }
}
