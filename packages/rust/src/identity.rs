use std::fmt;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::Error;

/// Your stable account ID, obtained from an authenticated server session.
///
/// Keep a separate [SubjectId] for each device.
#[derive(Clone, Eq, PartialEq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct ExternalId(String);

impl ExternalId {
    /// Validate an account ID without trimming or normalizing its contents.
    pub fn new(value: impl Into<String>) -> Result<Self, Error> {
        let value = value.into();
        if value.trim().is_empty() || value.chars().any(char::is_control) {
            return Err(Error::input(
                "supply a nonblank account ID without control characters",
            ));
        }
        Ok(Self(value))
    }

    /// The original account ID. Keep this out of logs.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for ExternalId {
    type Error = Error;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}

impl fmt::Debug for ExternalId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ExternalId([redacted])")
    }
}

/// A device ID provided by the web or mobile SDK, including legacy IDs.
#[derive(Clone, Eq, PartialEq, Hash)]
pub struct SubjectId(String);

impl SubjectId {
    /// Accept a device ID that the service can receive as one URL path segment.
    pub fn new(value: impl Into<String>) -> Result<Self, Error> {
        let value = value.into();
        // The service measures length in UTF-16 code units.
        if value.trim().is_empty()
            || matches!(value.as_str(), "." | "..")
            || value.encode_utf16().count() > 255
            || value.chars().any(char::is_control)
        {
            return Err(Error::input(
                "supply a subject ID of 1 to 255 characters without control characters or dot segments",
            ));
        }
        Ok(Self(value))
    }

    /// The device ID. Keep this out of logs.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for SubjectId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SubjectId([redacted])")
    }
}

/// Account and optional provider to use for a sign-in operation.
///
/// Use the same provider when the device redeems an identity token.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity<'a> {
    external_id: &'a ExternalId,
    #[serde(skip_serializing_if = "Option::is_none")]
    identity_provider: Option<&'a str>,
}

impl<'a> Identity<'a> {
    /// Start with the account from your authenticated session.
    pub fn new(external_id: &'a ExternalId) -> Self {
        Self {
            external_id,
            identity_provider: None,
        }
    }

    /// Bind this identity to the issuer of the account ID, such as `workos`.
    pub fn with_provider(mut self, provider: &'a str) -> Result<Self, Error> {
        if provider.trim().is_empty() || provider.chars().any(char::is_control) {
            return Err(Error::input(
                "supply a nonblank identity provider or omit it",
            ));
        }
        self.identity_provider = Some(provider);
        Ok(self)
    }

    /// The account the device will identify as.
    pub fn external_id(self) -> &'a ExternalId {
        self.external_id
    }

    /// The provider to pass to the device, if configured.
    pub fn provider(self) -> Option<&'a str> {
        self.identity_provider
    }
}

impl fmt::Debug for Identity<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Identity([redacted])")
    }
}

/// A short-lived credential for one signed-in user. Send it only to that user's device.
///
/// Minting a token alone does not link the device. The device must use the token.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityToken {
    #[serde(deserialize_with = "crate::wire::nonempty")]
    token: String,
    /// The expiry reported by the service.
    #[serde(with = "time::serde::rfc3339")]
    pub expires_at: OffsetDateTime,
}

impl IdentityToken {
    /// Get the credential for a private, non-cacheable sign-in response. Never log it.
    pub fn expose_token(&self) -> &str {
        &self.token
    }
}

impl fmt::Debug for IdentityToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("IdentityToken")
            .field("expires_at", &self.expires_at)
            .finish_non_exhaustive()
    }
}

/// How Inth verified a device link.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum VerifiedBy {
    /// Server authorization with a secret key.
    SecretKey,
    /// A device presented a signed identity token.
    IdentityToken,
}

/// A successful link. Save the canonical UUID in place of a legacy subject ID.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    /// The linked account.
    pub external_id: ExternalId,
    /// The canonical subject UUID.
    #[serde(deserialize_with = "canonical_subject")]
    pub subject_id: SubjectId,
    /// The proof accepted by the service.
    pub verified_by: VerifiedBy,
}

fn canonical_subject<'de, D: serde::Deserializer<'de>>(d: D) -> Result<SubjectId, D::Error> {
    let value = String::deserialize(d)?;
    if value.len() != 36 || uuid::Uuid::try_parse(&value).is_err() {
        return Err(serde::de::Error::custom("expected a subject UUID"));
    }
    Ok(SubjectId(value))
}
