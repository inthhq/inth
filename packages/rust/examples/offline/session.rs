use axum::{
    Json,
    http::header::CACHE_CONTROL,
    response::{IntoResponse, Response},
};
use inth::{Client, Identity};
use serde_json::{Value, json};

// The caller supplies the authenticated session. Never take the account from a request parameter.
pub async fn session_response(client: &Client, session: Option<Identity<'_>>) -> Response {
    let mut user = Value::Null;
    if let Some(identity) = session {
        user = json!({"externalId": identity.external_id().as_str()});
        if let Some(provider) = identity.provider() {
            user["identityProvider"] = json!(provider);
        }
        match client.create_identity_token(identity).await {
            Ok(token) => user["identityToken"] = json!(token.expose_token()),
            Err(error) => {
                // Sign-in can still succeed. The device has no proof to link with.
                eprintln!("Could not issue an Inth identity token. {error}");
            }
        }
    }
    (
        [(CACHE_CONTROL, "private, no-store")],
        Json(json!({"user":user})),
    )
        .into_response()
}
