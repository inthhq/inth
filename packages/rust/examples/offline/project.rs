//! Scripted HTTP responses for the offline example only. Inth resolves policy on the service.

use axum::{
    Json, Router,
    extract::Query,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};
use tokio::{net::TcpListener, sync::watch, task::JoinHandle};

#[derive(Clone, Copy)]
pub enum Reply {
    Granted,
    Withdrawn,
    NoAnswer,
    Malformed,
    Unavailable,
}

pub struct Project {
    pub url: String,
    reply: watch::Sender<Reply>,
    task: JoinHandle<()>,
    tokens: Arc<AtomicUsize>,
}

impl Project {
    pub fn answer(&self, reply: Reply) {
        self.reply.send_replace(reply);
    }

    pub fn token_requests(&self) -> usize {
        self.tokens.load(Ordering::Relaxed)
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub async fn start() -> std::io::Result<Project> {
    with_tokens(true).await
}

pub async fn with_tokens(enabled: bool) -> std::io::Result<Project> {
    let socket = TcpListener::bind(("127.0.0.1", 0)).await?;
    let url = format!("http://{}", socket.local_addr()?);
    let (reply, checks) = watch::channel(Reply::Granted);
    let tokens = Arc::new(AtomicUsize::new(0));
    let counter = tokens.clone();

    let app = Router::new()
        .route(
            "/v1/consent/check",
            get(
                move |Query(query): Query<HashMap<String, String>>| async move {
                    assert_eq!(query["property"], "shop.example.com");
                    check(&query["externalId"], *checks.borrow())
                },
            ),
        )
        .route(
            "/v1/subjects/{id}/link",
            post(|Json(body): Json<Value>| async move {
                Json(json!({
                    "externalId":body["externalId"],
                    "subjectId":"0193e5a8-6f00-7c3a-8a1b-5d2e7f9a0b1c",
                    "verifiedBy":"secret_key"
                }))
            }),
        )
        .route(
            "/v1/subjects/identity-tokens",
            post(move || async move {
                counter.fetch_add(1, Ordering::Relaxed);
                if !enabled {
                    return (
                        StatusCode::NOT_FOUND,
                        Json(json!({"error":{"code":"identity_tokens_disabled"}})),
                    )
                        .into_response();
                }
                Json(json!({"token":"offline-token","expiresAt":"2030-01-02T03:04:05Z"}))
                    .into_response()
            }),
        );
    let task = tokio::spawn(async move { axum::serve(socket, app).await.unwrap() });
    Ok(Project {
        url,
        reply,
        task,
        tokens,
    })
}

fn check(account: &str, reply: Reply) -> Response {
    let categories = match reply {
        Reply::Granted => json!({"analytics":true}),
        Reply::Withdrawn => json!({"analytics":false}),
        Reply::NoAnswer => json!({}),
        Reply::Malformed => return Json(json!({"categories":{"analytics":true}})).into_response(),
        Reply::Unavailable => {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        }
    };
    Json(json!({
        "categories": categories, "optOut":null,
        "sync":{"externalId":account, "checkedAt":123, "choices":{}, "vendors":{}, "optIn":{}, "optOut":null}
    })).into_response()
}
