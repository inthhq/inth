package inth

import (
	"context"
	"net/url"
	"strings"
	"unicode/utf8"
)

func validID(id ExternalID) bool {
	return strings.TrimSpace(string(id)) != "" && utf8.ValidString(string(id)) && !strings.ContainsRune(string(id), 0)
}

// CheckConsent asks Inth for the current answers on one property or explicitly
// across all properties. It never reuses a previous result. On failure the
// returned Consent has no grants. Check err before using the result.
func (c *Client) CheckConsent(ctx context.Context, account ExternalID, scope Scope) (Consent, error) {
	if !validID(account) {
		return Consent{}, invalid("pass a non-empty external ID from the authenticated session")
	}
	if !scope.valid() {
		return Consent{}, invalid("use Property with a lowercase host or app ID, or explicitly select AllProperties()")
	}
	values := url.Values{"externalId": {string(account)}}
	if !scope.all {
		values.Set("property", scope.property)
	}
	req := request{path: "/v1/consent/check?" + values.Encode(), repeatable: true}
	return send(ctx, c, req, func(data []byte) (Consent, bool) {
		var result Consent
		doc := parseObject(data)
		if doc == nil || !readMap(doc["categories"], &result.categories, decision) ||
			!readNullable(doc["optOut"], &result.OptOut, readOptOut) ||
			!readSnapshot(doc["sync"], &result.Sync) || result.Sync.ExternalID != account {
			return Consent{}, false
		}
		return result, true
	})
}

func decision(data raw) (Decision, bool) {
	switch string(data) {
	case "true":
		return Granted, true
	case "false":
		return Denied, true
	default:
		return Unspecified, false
	}
}

func readOptOut(data raw, dst *OptOut) bool {
	o := make(object)
	return data.unpack(o) && readBool(o["advertising"], &dst.Advertising) &&
		readBool(o["limitSensitive"], &dst.LimitSensitive) && readBool(o["sale"], &dst.Sale) &&
		readTime(o["recordedAt"], &dst.RecordedAt) && readRights(o["rights"], &dst.Rights)
}

func readSyncOptOut(data raw, dst *SyncOptOut) bool {
	o := make(object)
	return data.unpack(o) && read(o["method"], &dst.Method) &&
		readTime(o["recordedAt"], &dst.RecordedAt) && readRights(o["rights"], &dst.Rights)
}

func readSnapshot(data raw, dst *SyncSnapshot) bool {
	o := make(object)
	return data.unpack(o) && read(o["externalId"], &dst.ExternalID) &&
		readTime(o["checkedAt"], &dst.CheckedAt) &&
		readMap(o["choices"], &dst.Choices, readChoice) &&
		readMap(o["vendors"], &dst.Vendors, readVendor) &&
		readNullable(o["optOut"], &dst.OptOut, readSyncOptOut) &&
		(o["optIn"] == nil || readMap(o["optIn"], &dst.OptIn, timestamp))
}

func readVendor(data raw) (VendorChoice, bool) {
	var dst VendorChoice
	o := make(object)
	ok := data.unpack(o) && readBool(o["value"], &dst.Value) && readTime(o["confirmedAt"], &dst.ConfirmedAt)
	return dst, ok
}

func readChoice(data raw) (Choice, bool) {
	var choice Choice
	o, basis := make(object), make(object)
	if !data.unpack(o) || !readBool(o["value"], &choice.Value) || !readTime(o["confirmedAt"], &choice.ConfirmedAt) ||
		!o["basis"].unpack(basis) || !read(basis["kind"], &choice.Basis.Kind) {
		return Choice{}, false
	}
	if value := o["expiresAt"]; value != nil {
		expires, ok := timestamp(value)
		if !ok {
			return Choice{}, false
		}
		choice.ExpiresAt = &expires
	}
	switch choice.Basis.Kind {
	case "choice-v1":
		if !read(basis["fingerprint"], &choice.Basis.Fingerprint) || choice.Basis.Fingerprint == "" {
			return Choice{}, false
		}
	case "legacy-v2":
		if value := basis["materialFingerprint"]; value != nil && !read(value, &choice.Basis.MaterialFingerprint) {
			return Choice{}, false
		}
	default:
		return Choice{}, false
	}
	return choice, true
}
