// Package inth checks consent and links devices to signed-in accounts from a Go
// server. Reuse a Client across requests. For an opt-in job, check the original
// property just before delivery and require an explicit Granted decision.
//
// The module supports the current and previous Go releases (Go 1.26 and 1.27).
// It uses only the standard library.
package inth

import (
	"maps"
	"regexp"
	"time"
)

// ExternalID identifies an account in your authenticated application.
type ExternalID string

// SubjectID identifies a browser or app installation known to Inth.
type SubjectID string

// Scope selects which properties contribute category choices. Its zero value
// is invalid. Account-wide opt-outs still apply to a single property.
type Scope struct {
	property string
	all      bool
}

// Property selects a lowercase host name or app ID, without a scheme, port or
// path. CheckConsent rejects an invalid value before making a request.
func Property(hostOrBundleID string) Scope { return Scope{property: hostOrBundleID} }

// AllProperties explicitly combines answers across the whole project.
func AllProperties() Scope { return Scope{all: true} }

var propertyPattern = regexp.MustCompile(`^[a-z0-9_-]+(\.[a-z0-9_-]+)*$`)

func (s Scope) valid() bool {
	return s.all || (len(s.property) <= 253 && propertyPattern.MatchString(s.property))
}

// Category is a built-in consent category. Use Consent.CustomCategory for project keys.
type Category uint8

const (
	Analytics Category = iota + 1
	Marketing
	Experience
	Functionality
)

// String returns the category key used by the API or "" for an unknown category.
func (c Category) String() string {
	switch c {
	case Analytics:
		return "analytics"
	case Marketing:
		return "marketing"
	case Experience:
		return "experience"
	case Functionality:
		return "functionality"
	default:
		return ""
	}
}

// Decision is the service's current answer for one category.
type Decision uint8

const (
	// Unspecified means there is no current answer, including after expiry.
	Unspecified Decision = iota
	// Granted is an explicit yes.
	Granted
	// Denied is an explicit no.
	Denied
)

func (d Decision) String() string {
	switch d {
	case Granted:
		return "granted"
	case Denied:
		return "denied"
	case Unspecified:
		return "unspecified"
	default:
		return "invalid"
	}
}

// Consent contains the effective categories and account-wide opt-out state
// returned by a single check. Use Sync only for the separate sync snapshot.
type Consent struct {
	categories map[string]Decision
	OptOut     *OptOut
	Sync       SyncSnapshot
}

// Category returns Unspecified if there is no current answer.
func (c Consent) Category(category Category) Decision {
	if key := category.String(); key != "" {
		return c.categories[key]
	}
	return Unspecified
}

// CustomCategory looks up an exact project key. An absent key is Unspecified.
func (c Consent) CustomCategory(key string) Decision { return c.categories[key] }

// Categories returns a copy of all answered categories, including custom keys.
func (c Consent) Categories() map[string]Decision { return maps.Clone(c.categories) }

// OptOut describes the effective opt-out across linked devices and properties.
// A category decision alone cannot answer a question about sale or sharing.
type OptOut struct {
	Advertising    bool
	LimitSensitive bool
	RecordedAt     time.Time
	Rights         []string
	Sale           bool
}

// SyncSnapshot holds the service's cross-device snapshot at CheckedAt.
// OptIn is nil for older responses that did not include it.
type SyncSnapshot struct {
	CheckedAt  time.Time
	ExternalID ExternalID
	Choices    map[string]Choice
	OptIn      map[string]time.Time
	OptOut     *SyncOptOut
	Vendors    map[string]VendorChoice
}

// Choice holds a recorded category choice. ExpiresAt is nil when omitted.
type Choice struct {
	Basis       ChoiceBasis
	ConfirmedAt time.Time
	ExpiresAt   *time.Time
	Value       bool
}

// ChoiceBasis identifies the prompt or legacy policy behind a choice.
type ChoiceBasis struct {
	Kind                string
	Fingerprint         string
	MaterialFingerprint string
}

// VendorChoice is a recorded answer for one vendor in the sync snapshot.
type VendorChoice struct {
	ConfirmedAt time.Time
	Value       bool
}

// SyncOptOut is the raw opt-out in the snapshot. See Consent.OptOut for the
// effective state.
type SyncOptOut struct {
	Method     string
	RecordedAt time.Time
	Rights     []string
}

// Identity names a signed-in account. If you set IdentityProvider, use the
// same provider when the browser or app identifies itself.
type Identity struct {
	ExternalID       ExternalID `json:"externalId"`
	IdentityProvider string     `json:"identityProvider,omitempty"`
}

// IdentifyParams connects an account to a trusted device subject ID.
type IdentifyParams struct {
	ExternalID       ExternalID
	SubjectID        SubjectID
	IdentityProvider string
}
