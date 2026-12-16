package inth

import (
	"context"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
)

// IdentityToken is short-lived proof for one authenticated session. Its
// credential is omitted from formatted output and JSON. Never log Token().
type IdentityToken struct {
	token     string
	ExpiresAt time.Time
}

// Token returns the credential to pass as identityToken to the browser or app.
// Use a private, no-store response and send it only to the signed-in user.
func (t IdentityToken) Token() string { return t.token }

func (IdentityToken) String() string     { return "inth.IdentityToken{redacted}" }
func (t IdentityToken) GoString() string { return t.String() }

func (i Identity) validate() error {
	if !validID(i.ExternalID) {
		return invalid("pass a non-empty external ID from the authenticated session")
	}
	if p := i.IdentityProvider; p != "" && (!utf8.ValidString(p) || strings.TrimSpace(p) == "" || strings.ContainsRune(p, 0)) {
		return invalid("pass a valid identity provider or omit it")
	}
	return nil
}

// CreateIdentityToken mints proof of the signed-in account. This call alone
// does not link a device. Pass the token, external ID and any identity provider
// to the web or mobile SDK. Mint a fresh token on renewal.
func (c *Client) CreateIdentityToken(ctx context.Context, identity Identity) (IdentityToken, error) {
	if err := identity.validate(); err != nil {
		return IdentityToken{}, err
	}
	req := request{path: "/v1/subjects/identity-tokens", identity: &identity}
	return send(ctx, c, req, func(data []byte) (IdentityToken, bool) {
		doc := parseObject(data)
		var result IdentityToken
		if doc == nil || !read(doc["token"], &result.token) || strings.TrimSpace(result.token) == "" ||
			!read(doc["expiresAt"], &result.ExpiresAt) {
			return IdentityToken{}, false
		}
		return result, true
	})
}

// Verification names what vouched for a device link.
type Verification string

const (
	VerifiedBySecretKey     Verification = "secret_key"
	VerifiedByIdentityToken Verification = "identity_token"
)

// Link names the canonical subject UUID, even for a legacy device ID.
type Link struct {
	ExternalID ExternalID
	SubjectID  SubjectID
	VerifiedBy Verification
}

var uuidPattern = regexp.MustCompile(`(?i)^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

func validSubject(id SubjectID) bool {
	if id == "" || id == "." || id == ".." || !utf8.ValidString(string(id)) {
		return false
	}
	// The service measures historical IDs in UTF-16 code units.
	units := 0
	for _, r := range id {
		units += utf16.RuneLen(r)
		if unicode.IsControl(r) || units > 255 {
			return false
		}
	}
	return true
}

// Identify links a trusted device ID to the authenticated account. Repeating
// the same link is safe. Without a trusted subject ID, skip this call.
// Use CreateIdentityToken only if a signed-in app can consume the proof.
func (c *Client) Identify(ctx context.Context, params IdentifyParams) (Link, error) {
	identity := Identity{ExternalID: params.ExternalID, IdentityProvider: params.IdentityProvider}
	if err := identity.validate(); err != nil {
		return Link{}, err
	}
	if !validSubject(params.SubjectID) {
		return Link{}, invalid("pass a valid subject ID from the device")
	}
	req := request{path: "/v1/subjects/" + url.PathEscape(string(params.SubjectID)) + "/link", identity: &identity, repeatable: true}
	return send(ctx, c, req, func(data []byte) (Link, bool) {
		doc := parseObject(data)
		var result Link
		if doc == nil || !read(doc["externalId"], &result.ExternalID) || result.ExternalID != params.ExternalID ||
			!read(doc["subjectId"], &result.SubjectID) || !uuidPattern.MatchString(string(result.SubjectID)) ||
			!read(doc["verifiedBy"], &result.VerifiedBy) || (result.VerifiedBy != VerifiedBySecretKey && result.VerifiedBy != VerifiedByIdentityToken) {
			return Link{}, false
		}
		return result, true
	})
}
