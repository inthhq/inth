use std::{
    env, fmt,
    net::IpAddr,
    time::{Duration, SystemTime},
};

use reqwest::{
    RequestBuilder, Response, StatusCode, Url,
    header::{AUTHORIZATION, HeaderMap, HeaderValue, RETRY_AFTER},
};
use serde::de::DeserializeOwned;
use tokio::time::{Instant, sleep, timeout_at};

use crate::{
    Consent, Error, ExternalId, Identity, IdentityToken, Link, Scope, SubjectId, wire::Object,
};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const MAX_BODY: usize = 1024 * 1024;
const MAX_WAIT: Duration = Duration::from_secs(5);

/// A reusable async client. Clones share the HTTP pool and never cache consent.
///
/// Build it once at startup. Run calls on Tokio with I/O and time enabled.
/// Dropping a pending call cancels the operation and any retry wait.
#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    base: Url,
    timeout: Duration,
    max_retries: u8,
}

impl fmt::Debug for Client {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Client")
            .field("timeout", &self.timeout)
            .field("max_retries", &self.max_retries)
            .finish_non_exhaustive()
    }
}

/// Configures the time and retry budget shared by the client's calls.
///
/// ```
/// use std::time::Duration;
/// use inth::Client;
///
/// let client = Client::builder("https://example.inth.app", "example-only")
///     .timeout(Duration::from_secs(2))
///     .max_retries(1)
///     .build()?;
/// # Ok::<(), inth::Error>(())
/// ```
#[must_use]
pub struct ClientBuilder<'a> {
    project_url: &'a str,
    secret_key: &'a str,
    timeout: Duration,
    max_retries: u8,
}

impl ClientBuilder<'_> {
    /// Set the total budget, including response reads and retry waits. Defaults to 10 seconds.
    pub fn timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// Allow up to this many additional attempts, from 0 through 5. Defaults to 2.
    pub fn max_retries(mut self, max_retries: u8) -> Self {
        self.max_retries = max_retries;
        self
    }

    /// Validate credentials and construct the shared HTTP pool without making a request.
    pub fn build(self) -> Result<Client, Error> {
        let base = project_url(self.project_url)?;
        if self.timeout.is_zero() || self.timeout > Duration::from_secs(86400) {
            return Err(Error::configuration(
                "set a positive timeout of at most one day",
            ));
        }
        if self.max_retries > 5 {
            return Err(Error::configuration("set max_retries between 0 and 5"));
        }
        let secret = self.secret_key.trim();
        if secret.is_empty() || !secret.bytes().all(|c| c.is_ascii_graphic()) {
            return Err(Error::configuration(
                "set INTH_SECRET_KEY to a valid server secret",
            ));
        }
        let mut bearer = HeaderValue::from_str(&format!("Bearer {secret}"))
            .map_err(|_| Error::configuration("invalid secret key"))?;
        bearer.set_sensitive(true);
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, bearer);
        headers.insert("x-inth-version", HeaderValue::from_static(VERSION));
        headers.insert(
            "x-inth-sdk",
            HeaderValue::from_static(concat!(
                "inth-rust@",
                env!("CARGO_PKG_VERSION"),
                "; mode=hosted"
            )),
        );
        let http = reqwest::Client::builder()
            .user_agent(concat!("inth-rust/", env!("CARGO_PKG_VERSION")))
            .default_headers(headers)
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .build()
            .map_err(|_| Error::configuration("could not initialize the HTTP client"))?;
        Ok(Client {
            http,
            base,
            timeout: self.timeout,
            max_retries: self.max_retries,
        })
    }
}

fn project_url(value: &str) -> Result<Url, Error> {
    let value = value.trim().trim_end_matches('/');
    let invalid = || {
        Error::configuration(
            "set INTH_PROJECT_URL to the HTTPS project URL without credentials, a query or a fragment",
        )
    };
    let url = Url::parse(value).map_err(|_| invalid())?;
    // URL parsers can silently repair missing slashes or discard empty user info.
    let (scheme, rest) = value.split_once("://").ok_or_else(invalid)?;
    let authority = rest.split('/').next().ok_or_else(invalid)?;
    let host = url.host_str().ok_or_else(invalid)?;
    let loopback = host == "localhost"
        || host.ends_with(".localhost")
        || host
            .trim_matches(['[', ']'])
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback());
    if !(url.scheme() == "https" || (url.scheme() == "http" && loopback))
        || !scheme.eq_ignore_ascii_case(url.scheme())
        || authority.is_empty()
        || authority.contains('@')
        || url.query().is_some()
        || url.fragment().is_some()
        || value.contains('\\')
        || value.chars().any(char::is_whitespace)
    {
        return Err(invalid());
    }
    Ok(url)
}

impl Client {
    /// Use the project URL from the dashboard and a server secret.
    /// HTTPS is required except on loopback for local testing.
    pub fn new(project_url: &str, secret_key: &str) -> Result<Self, Error> {
        Self::builder(project_url, secret_key).build()
    }

    /// Read `INTH_PROJECT_URL` and `INTH_SECRET_KEY` at startup.
    pub fn from_env() -> Result<Self, Error> {
        let url = env::var("INTH_PROJECT_URL")
            .map_err(|_| Error::configuration("set INTH_PROJECT_URL"))?;
        let key =
            env::var("INTH_SECRET_KEY").map_err(|_| Error::configuration("set INTH_SECRET_KEY"))?;
        Self::new(&url, &key)
    }

    /// Set an explicit deadline or retry budget before building the client.
    pub fn builder<'a>(project_url: &'a str, secret_key: &'a str) -> ClientBuilder<'a> {
        ClientBuilder {
            project_url,
            secret_key,
            timeout: Duration::from_secs(10),
            max_retries: 2,
        }
    }

    /// Read the latest answers for one account and an explicit scope.
    ///
    /// Use [Scope::property] for the site or app that produced the job. Only
    /// [Scope::all_properties] combines answers across the project.
    /// A missing or expired answer yields [crate::Choice::Unspecified].
    /// If the call returns [Error], leave the job unsent.
    ///
    /// # Check a custom category
    ///
    /// ```rust
    /// use inth::{Category, Choice, Client, Error, ExternalId, Scope};
    ///
    /// async fn product_insights(client: &Client, account: &ExternalId) -> Result<Choice, Error> {
    ///     let scope = Scope::property("shop.example.com")?;
    ///     let consent = client.check_consent(account, scope).await?;
    ///     Ok(consent.category(Category::Custom("product_insights")))
    /// }
    /// ```
    ///
    /// # Catch mistakes at compile time
    ///
    /// Pass an account ID, never a device ID.
    ///
    /// ```compile_fail,E0308
    /// # use inth::{Client, SubjectId, Scope};
    /// # async fn check(client: &Client, device: &SubjectId) {
    /// client.check_consent(device, Scope::all_properties()).await.unwrap();
    /// # }
    /// ```
    ///
    /// Omitting scope is a compile-time error.
    ///
    /// ```compile_fail,E0061
    /// # use inth::{Client, ExternalId};
    /// # async fn check(client: &Client, account: &ExternalId) {
    /// client.check_consent(account).await.unwrap();
    /// # }
    /// ```
    pub async fn check_consent(
        &self,
        account: &ExternalId,
        scope: Scope,
    ) -> Result<Consent, Error> {
        let mut url = self.route(&["v1", "consent", "check"]);
        url.query_pairs_mut()
            .append_pair("externalId", account.as_str());
        if let Some(property) = scope.property_name() {
            url.query_pairs_mut().append_pair("property", property);
        }
        let reply = self.send(|| self.http.get(url.clone())).await?;
        let answer: Consent =
            reply.decode("expected valid categories, optOut and sync for the consent check")?;
        if answer.sync.external_id != *account {
            return Err(reply.invalid("the consent snapshot belongs to a different account"));
        }
        Ok(answer)
    }

    /// Mint a fresh token for a signed-in user's device.
    ///
    /// Send it with the matching account and provider in a private, no-store response.
    /// The device must use it to link. If [Error::api_code] is `identity_tokens_disabled`,
    /// continue sign-in without claiming the device has linked.
    ///
    /// # Return a private session response
    ///
    /// This example uses Axum and `serde_json`. Supply the [Identity] from
    /// the verified session. Pass `None` for a signed-out request.
    ///
    /// ```rust
    #[doc = include_str!("../examples/offline/session.rs")]
    /// ```
    pub async fn create_identity_token(
        &self,
        identity: Identity<'_>,
    ) -> Result<IdentityToken, Error> {
        let url = self.route(&["v1", "subjects", "identity-tokens"]);
        self.send(|| self.http.post(url.clone()).json(&identity))
            .await?
            .decode("expected an identity token and an RFC 3339 expiry")
    }

    /// Link a trusted device subject to the authenticated account. The same link is safe to repeat.
    ///
    /// Skip this call if the subject ID is absent. Use [Self::create_identity_token]
    /// when the device needs to perform the link itself.
    ///
    /// # Save the canonical subject ID
    ///
    /// ```rust
    /// use inth::{Client, Error, ExternalId, Identity, SubjectId};
    ///
    /// async fn link_device(
    ///     client: &Client,
    ///     account: &ExternalId,
    ///     device: &SubjectId,
    /// ) -> Result<SubjectId, Error> {
    ///     let link = client.identify(device, Identity::new(account)).await?;
    ///     Ok(link.subject_id)
    /// }
    /// ```
    ///
    /// Passing an account ID in place of a device ID fails at compile time.
    ///
    /// ```compile_fail,E0308
    /// # use inth::{Client, ExternalId, Identity};
    /// # async fn link(client: &Client, account: &ExternalId) {
    /// client.identify(account, Identity::new(account)).await.unwrap();
    /// # }
    /// ```
    pub async fn identify(
        &self,
        subject: &SubjectId,
        identity: Identity<'_>,
    ) -> Result<Link, Error> {
        let url = self.route(&["v1", "subjects", subject.as_str(), "link"]);
        let reply = self
            .send(|| self.http.post(url.clone()).json(&identity))
            .await?;
        let link: Link = reply
            .decode("expected an account, subject UUID and verification method for the link")?;
        if link.external_id != *identity.external_id() {
            return Err(reply.invalid("the subject link belongs to a different account"));
        }
        Ok(link)
    }

    fn route(&self, segments: &[&str]) -> Url {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .expect("validated HTTP base")
            .pop_if_empty()
            .extend(segments);
        url
    }

    async fn send(&self, request: impl Fn() -> RequestBuilder) -> Result<Reply, Error> {
        let deadline = Instant::now() + self.timeout;
        let mut retries = 0;
        loop {
            if Instant::now() >= deadline {
                return Err(Error::timeout());
            }
            let err = match send_once(request(), deadline).await {
                Ok(answer) => return Ok(answer),
                Err(err) => err,
            };
            // An edge challenge will outlast this call. More attempts add to the burst.
            if err.challenge || retries == self.max_retries || !err.is_retryable() {
                return Err(err);
            }
            let wait = err
                .retry_after()
                .unwrap_or_else(|| Duration::from_millis(fastrand::u64(0..=250 << retries)));
            if wait > MAX_WAIT || wait >= deadline.saturating_duration_since(Instant::now()) {
                return Err(err);
            }
            retries += 1;
            sleep(wait).await;
        }
    }
}

// Only complete HTTP 200 responses reach the operation-specific decoder.
struct Reply {
    bytes: Vec<u8>,
    request_id: Option<String>,
}

impl Reply {
    fn decode<T: DeserializeOwned>(&self, expected: &'static str) -> Result<T, Error> {
        serde_json::from_slice::<Object<T>>(&self.bytes)
            .map(|o| o.0)
            .map_err(|_| self.invalid(expected))
    }

    fn invalid(&self, reason: &'static str) -> Error {
        Error::unexpected(reason).with_response(200, self.request_id.clone())
    }
}

async fn send_once(request: RequestBuilder, deadline: Instant) -> Result<Reply, Error> {
    let response = timeout_at(deadline, request.send())
        .await
        .map_err(|_| Error::timeout())?
        .map_err(Error::network)?;
    let status = response.status();
    let headers = response.headers();
    let request_id = headers
        .get("x-request-id")
        .and_then(|h| h.to_str().ok())
        .map(str::to_owned);
    if status.is_redirection() {
        return Err(Error::unexpected("redirect refused. Check the project URL")
            .with_response(status.as_u16(), request_id));
    }
    if !status.is_success() {
        let retry_after = headers
            .get(RETRY_AFTER)
            .and_then(|h| h.to_str().ok())
            .and_then(retry_delay);
        let challenge = headers
            .get("x-vercel-mitigated")
            .is_some_and(|v| v == "challenge");
        // Even a truncated or non-JSON error page must preserve the original status.
        let bytes = if challenge {
            Vec::new()
        } else {
            body(response, deadline).await.unwrap_or_default()
        };
        return Err(Error::refused(
            status.as_u16(),
            request_id,
            retry_after,
            &bytes,
            challenge,
        ));
    }
    if status != StatusCode::OK {
        return Err(Error::unexpected("expected a complete HTTP 200 response")
            .with_response(status.as_u16(), request_id));
    }
    match body(response, deadline).await {
        Ok(bytes) => Ok(Reply { bytes, request_id }),
        Err(error) => Err(error.with_response(status.as_u16(), request_id)),
    }
}

async fn body(mut response: Response, deadline: Instant) -> Result<Vec<u8>, Error> {
    let too_large = || Error::unexpected("response exceeds 1 MiB");
    if response
        .content_length()
        .is_some_and(|len| len > MAX_BODY as u64)
    {
        return Err(too_large());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = timeout_at(deadline, response.chunk())
        .await
        .map_err(|_| Error::timeout())?
        .map_err(Error::network)?
    {
        if chunk.len() > MAX_BODY - bytes.len() {
            return Err(too_large());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn retry_delay(value: &str) -> Option<Duration> {
    let value = value.trim();
    if !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) {
        return Some(Duration::from_secs(value.parse().unwrap_or(u64::MAX)));
    }
    let date = httpdate::parse_http_date(value).ok()?;
    Some(date.duration_since(SystemTime::now()).unwrap_or_default())
}
