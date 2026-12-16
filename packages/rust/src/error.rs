use std::{fmt, time::Duration};

/// The reason a call failed. Match this before inspecting the service's [API code](Error::api_code).
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[non_exhaustive]
pub enum ErrorKind {
    /// Missing credentials, invalid URL or invalid client options.
    Configuration,
    /// An identifier, property or provider failed local validation.
    InvalidInput,
    /// The service rejected the request.
    InvalidRequest,
    /// The key was missing, expired or invalid.
    Unauthorized,
    /// The key lacks permission for this operation.
    Forbidden,
    /// The resource or feature is unavailable for this project.
    NotFound,
    /// The service cannot use the supplied subject or account. Inspect [Error::api_code].
    Conflict,
    /// The project or edge is limiting requests.
    RateLimited,
    /// The connection failed before an answer was available.
    Network,
    /// The call ran out of time or the server returned a timeout.
    Timeout,
    /// The service returned a server error.
    Server,
    /// A redirect, oversized body or malformed answer prevented validation.
    UnexpectedResponse,
}

/// A failure, distinct from any consent decision.
///
/// `Display` and `Debug` omit URLs, response bodies and server-supplied text.
/// Treat [request IDs](Self::request_id) and [API codes](Self::api_code) as untrusted input.
pub struct Error {
    kind: ErrorKind,
    message: &'static str,
    status: Option<u16>,
    request_id: Option<String>,
    api_code: Option<String>,
    retry_after: Option<Duration>,
    pub(crate) challenge: bool,
}

impl Error {
    /// Stable category for handling a failure.
    pub fn kind(&self) -> ErrorKind {
        self.kind
    }

    /// HTTP status, if the service replied.
    pub fn status(&self) -> Option<u16> {
        self.status
    }

    /// The service's code, including codes added after this crate was released.
    pub fn api_code(&self) -> Option<&str> {
        self.api_code.as_deref()
    }

    /// ID to quote to Inth support, when supplied.
    pub fn request_id(&self) -> Option<&str> {
        self.request_id.as_deref()
    }

    /// Minimum delay requested by the server, measured from the response.
    pub fn retry_after(&self) -> Option<Duration> {
        self.retry_after
    }

    /// Whether the same operation may succeed later. Respect [retry_after](Self::retry_after).
    pub fn is_retryable(&self) -> bool {
        matches!(
            self.kind,
            ErrorKind::Timeout | ErrorKind::Network | ErrorKind::RateLimited
        ) || matches!(self.status, Some(500 | 502 | 503 | 504))
    }

    fn new(kind: ErrorKind, message: &'static str) -> Self {
        Self {
            kind,
            message,
            status: None,
            api_code: None,
            request_id: None,
            retry_after: None,
            challenge: false,
        }
    }

    pub(crate) fn input(message: &'static str) -> Self {
        Self::new(ErrorKind::InvalidInput, message)
    }

    pub(crate) fn configuration(message: &'static str) -> Self {
        Self::new(ErrorKind::Configuration, message)
    }

    pub(crate) fn timeout() -> Self {
        Self::new(ErrorKind::Timeout, "the request deadline elapsed")
    }

    pub(crate) fn network(err: reqwest::Error) -> Self {
        // A reqwest error may include the complete URL, including the account ID.
        if err.is_timeout() {
            Self::timeout()
        } else {
            Self::new(
                ErrorKind::Network,
                "could not complete the request to the project",
            )
        }
    }

    pub(crate) fn unexpected(reason: &'static str) -> Self {
        Self::new(ErrorKind::UnexpectedResponse, reason)
    }

    pub(crate) fn with_response(mut self, status: u16, request_id: Option<String>) -> Self {
        self.status = Some(status);
        self.request_id = request_id;
        self
    }

    pub(crate) fn refused(
        status: u16,
        request_id: Option<String>,
        retry_after: Option<Duration>,
        body: &[u8],
        challenge: bool,
    ) -> Self {
        use ErrorKind::*;
        let body = serde_json::from_slice::<serde_json::Value>(body).unwrap_or_default();
        let api_code = body["error"]["code"]
            .as_str()
            .or_else(|| body["code"].as_str())
            .or_else(|| body["cause"]["code"].as_str());
        let (kind, message) = match status {
            _ if challenge => (
                RateLimited,
                "the edge challenged the request. Try again later",
            ),
            401 => (Unauthorized, "check the project URL and secret key"),
            403 => (Forbidden, "the key lacks permission for this operation"),
            404 if api_code == Some("identity_tokens_disabled") => {
                (NotFound, "identity tokens are disabled for this project")
            }
            404 => (NotFound, "check the project URL and requested resource"),
            408 => (Timeout, "the service timed out"),
            409 if api_code == Some("subject_conflict") => (
                Conflict,
                "this device subject can no longer record choices. Obtain a new ID from the device SDK",
            ),
            409 if api_code == Some("identity_conflict") => (
                Conflict,
                "this account can no longer record choices. Stop linking it",
            ),
            409 => (
                Conflict,
                "the request conflicts with the project's current state",
            ),
            429 => (RateLimited, "the service is rate limiting requests"),
            500..=599 => (Server, "the service could not handle the request"),
            _ => (InvalidRequest, "the service rejected the request"),
        };
        Self {
            kind,
            message,
            status: Some(status),
            retry_after,
            challenge,
            api_code: api_code.map(str::to_owned),
            request_id: request_id.or_else(|| body["requestId"].as_str().map(str::to_owned)),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Inth {:?} error", self.kind)?;
        if let Some(status) = self.status {
            write!(f, " (HTTP {status})")?;
        }
        write!(f, ": {}", self.message)
    }
}

impl fmt::Debug for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Error")
            .field("kind", &self.kind)
            .field("message", &self.message)
            .field("status", &self.status)
            .field("retry_after", &self.retry_after)
            .finish_non_exhaustive()
    }
}

impl std::error::Error for Error {}
