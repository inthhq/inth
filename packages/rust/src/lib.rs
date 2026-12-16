//! Check consent before sending an event from a Rust server.
//!
//! Create one [Client] at startup with [Client::from_env]. Clone it to share the
//! connection pool. The client reads `INTH_PROJECT_URL` and `INTH_SECRET_KEY`.
//! Run the async methods on Tokio with I/O and time enabled.
//!
//! # Check consent at delivery
//!
//! This is the worker from `examples/offline/worker.rs`. Queue the authenticated
//! [ExternalId] and the original property. Call [Client::check_consent] again
//! after a queue delay, because the user can withdraw on another device.
//!
//! ```rust
#![doc = include_str!("../examples/offline/worker.rs")]
//! ```
//!
//! Only [Choice::Granted] sends this event. [Choice::Denied] means refusal.
//! [Choice::Unspecified] means no current answer. An [Error] leaves the job
//! unsent. See [Error::is_retryable] before retrying.
//!
//! # Link a device at sign-in
//!
//! - Call [Client::identify] with a trusted [SubjectId] to link the device directly.
//! - Call [Client::create_identity_token] when the device needs to link itself.
//!   Send the token only to that user's device in a private, no-store response.
//!
//! Run `cargo run --locked --example offline` from the unpacked crate to test
//! the worker without a project key. The package's `AGENTS.md` indexes the guides.
#![forbid(unsafe_code)]
#![warn(missing_docs)]

// Keep each guide's file and line numbers in doctest failures.
#[cfg(doctest)]
mod guides {
    #[doc = include_str!("../README.md")]
    mod worker {}

    #[doc = include_str!("../docs/identity.md")]
    mod identity {}

    #[doc = include_str!("../docs/errors.md")]
    mod errors {}
}

mod client;
mod consent;
mod error;
mod identity;
mod wire;

pub use client::{Client, ClientBuilder};
pub use consent::{
    Category, Choice, ChoiceBasis, Consent, OptOut, Scope, SyncChoice, SyncOptOut, SyncSnapshot,
    Timestamp, VendorChoice,
};
pub use error::{Error, ErrorKind};
pub use identity::{ExternalId, Identity, IdentityToken, Link, SubjectId, VerifiedBy};
