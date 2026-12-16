use std::{collections::BTreeMap, fmt};

use serde::{Deserialize, Serialize};

use crate::{Error, ExternalId, wire};

/// Which properties contribute answers. A property never limits a person's project-wide opt-outs.
#[derive(Clone, Eq, PartialEq)]
pub struct Scope(Option<String>);

impl Scope {
    /// Restrict answers to one lower-case host name, application ID or bundle ID.
    ///
    /// ```
    /// # use inth::Scope;
    /// let shop = Scope::property("shop.example.com")?;
    /// let app = Scope::property("com.example.shop")?;
    /// # Ok::<(), inth::Error>(())
    /// ```
    pub fn property(value: impl Into<String>) -> Result<Self, Error> {
        let value = value.into();
        if value.len() > 253
            || value.split('.').any(|label| {
                label.is_empty()
                    || !label
                        .bytes()
                        .all(|c| matches!(c, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-'))
            })
        {
            return Err(Error::input(
                "supply a lower-case host name or app ID of up to 253 characters",
            ));
        }
        Ok(Self(Some(value)))
    }

    /// Count answers from all properties in the project.
    pub const fn all_properties() -> Self {
        Self(None)
    }

    /// The site or app being checked, or `None` for project-wide checks.
    pub fn property_name(&self) -> Option<&str> {
        self.0.as_deref()
    }
}

impl fmt::Debug for Scope {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(if self.0.is_some() {
            "Scope::property([redacted])"
        } else {
            "Scope::all_properties()"
        })
    }
}

/// A built-in category or an exact key defined by your project.
///
/// ```compile_fail,E0599
/// use inth::Category;
/// let category = Category::Analtyics;
/// ```
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[non_exhaustive]
pub enum Category<'a> {
    /// First-party analytics.
    Analytics,
    /// Experience.
    Experience,
    /// Functionality.
    Functionality,
    /// Marketing.
    Marketing,
    /// Use a custom project key verbatim. An unknown key yields [Choice::Unspecified].
    Custom(&'a str),
}

impl<'a> Category<'a> {
    /// The category's exact key in the project.
    pub const fn as_str(self) -> &'a str {
        match self {
            Self::Analytics => "analytics",
            Self::Experience => "experience",
            Self::Functionality => "functionality",
            Self::Marketing => "marketing",
            Self::Custom(key) => key,
        }
    }
}

/// An effective answer to a category check. Request failures travel separately as [Error].
///
/// A worker that requires opt-in may proceed only for [Choice::Granted].
///
/// ```compile_fail,E0004
/// use inth::Choice;
/// fn should_send(choice: Choice) -> bool {
///     match choice {
///         Choice::Granted => true,
///         Choice::Denied => false,
///         // Missing the case where no current answer exists.
///     }
/// }
/// ```
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[must_use]
pub enum Choice {
    /// Inth returned an explicit grant.
    Granted,
    /// Inth returned an explicit refusal.
    Denied,
    /// No current answer. This includes an expired grant.
    Unspecified,
}

impl Choice {
    fn from_answer(granted: bool) -> Self {
        if granted { Self::Granted } else { Self::Denied }
    }
}

/// A validated snapshot for one check. Check again after a queue delay.
#[must_use = "check the relevant category before processing the event"]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Consent {
    #[serde(deserialize_with = "wire::unique_map")]
    categories: BTreeMap<String, bool>,
    /// Effective opt-outs across the person and their linked devices.
    #[serde(deserialize_with = "wire::nullable")]
    pub opt_out: Option<OptOut>,
    /// Cross-device synchronization data, separate from the effective decisions.
    #[serde(deserialize_with = "wire::object")]
    pub sync: SyncSnapshot,
}

impl Consent {
    /// Read a named category or use [Category::Custom] for a project-defined key.
    ///
    /// ```compile_fail,E0308
    /// # use inth::Consent;
    /// # fn check(consent: &Consent) {
    /// consent.category("analytics");
    /// # }
    /// ```
    ///
    /// ```compile_fail,E0308
    /// # use inth::{Category, Consent};
    /// # fn check(consent: &Consent) {
    /// if consent.category(Category::Analytics) {}
    /// # }
    /// ```
    pub fn category(&self, category: Category<'_>) -> Choice {
        self.categories
            .get(category.as_str())
            .copied()
            .map(Choice::from_answer)
            .unwrap_or(Choice::Unspecified)
    }

    /// Iterate over the keys with a current answer, including custom categories.
    pub fn categories(&self) -> impl Iterator<Item = (&str, Choice)> {
        self.categories
            .iter()
            .map(|(key, &value)| (key.as_str(), Choice::from_answer(value)))
    }
}

impl fmt::Debug for Consent {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Consent")
            .field("checked_at", &self.sync.checked_at)
            .finish_non_exhaustive()
    }
}

/// A service timestamp measured in milliseconds since the Unix epoch.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Deserialize, Serialize)]
#[serde(try_from = "u64")]
pub struct Timestamp(u64);

impl Timestamp {
    /// Milliseconds since 1970-01-01 UTC.
    pub fn as_millis(self) -> u64 {
        self.0
    }
}

impl TryFrom<u64> for Timestamp {
    type Error = &'static str;

    fn try_from(value: u64) -> Result<Self, Self::Error> {
        if value > 8_640_000_000_000_000 {
            return Err("timestamp out of range");
        }
        Ok(Self(value))
    }
}

/// Project-wide effective rights, independent of the category answers.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptOut {
    /// Sharing or targeted advertising is restricted.
    pub advertising: bool,
    /// Use of sensitive data is restricted.
    pub limit_sensitive: bool,
    /// When the service recorded the opt-out.
    pub recorded_at: Timestamp,
    /// The rights reported by the service.
    pub rights: Vec<String>,
    /// Sale is restricted.
    pub sale: bool,
}

/// Cross-device sync data. Read [Consent::category] for the current category answer.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSnapshot {
    /// Server time when Inth read this snapshot.
    pub checked_at: Timestamp,
    /// Confirmation details keyed by category.
    #[serde(deserialize_with = "wire::objects")]
    pub choices: BTreeMap<String, SyncChoice>,
    /// The account associated with this response.
    pub external_id: ExternalId,
    /// The latest opt-in per right. Older responses omit this field.
    #[serde(
        default,
        deserialize_with = "wire::optional_map",
        skip_serializing_if = "Option::is_none"
    )]
    pub opt_in: Option<BTreeMap<String, Timestamp>>,
    /// Opt-out state in the sync snapshot.
    #[serde(deserialize_with = "wire::nullable")]
    pub opt_out: Option<SyncOptOut>,
    /// Confirmations keyed by vendor.
    #[serde(deserialize_with = "wire::objects")]
    pub vendors: BTreeMap<String, VendorChoice>,
}

impl fmt::Debug for SyncSnapshot {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SyncSnapshot")
            .field("checked_at", &self.checked_at)
            .finish_non_exhaustive()
    }
}

/// One category confirmation in the sync snapshot.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChoice {
    /// The policy basis of this confirmation.
    #[serde(deserialize_with = "wire::object")]
    pub basis: ChoiceBasis,
    /// When this category was confirmed.
    pub confirmed_at: Timestamp,
    /// End of a time-limited grant.
    #[serde(
        default,
        deserialize_with = "wire::optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub expires_at: Option<Timestamp>,
    /// The category choice at confirmation.
    pub value: bool,
}

/// Which prompt or policy was used for a confirmation.
#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "kind")]
pub enum ChoiceBasis {
    /// A prompt fingerprint.
    #[serde(rename = "choice-v1")]
    ChoiceV1 {
        /// The prompt shown to the user.
        #[serde(deserialize_with = "wire::nonempty")]
        fingerprint: String,
    },
    /// A legacy confirmation, optionally accompanied by a policy fingerprint.
    #[serde(rename = "legacy-v2")]
    LegacyV2 {
        /// The material policy fingerprint when the service returned one.
        #[serde(
            rename = "materialFingerprint",
            default,
            deserialize_with = "optional_fingerprint",
            skip_serializing_if = "Option::is_none"
        )]
        material_fingerprint: Option<String>,
    },
}

fn optional_fingerprint<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<String>, D::Error> {
    wire::nonempty(d).map(Some)
}

/// An opt-out confirmation in the sync snapshot.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOptOut {
    /// How the user exercised these rights.
    pub method: String,
    /// When the service recorded the action.
    pub recorded_at: Timestamp,
    /// The rights the user exercised.
    pub rights: Vec<String>,
}

/// One vendor confirmation in the sync snapshot.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VendorChoice {
    /// When the user confirmed this vendor choice.
    pub confirmed_at: Timestamp,
    /// The recorded vendor choice.
    pub value: bool,
}
