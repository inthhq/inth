// Run from the Go module or a separate consumer with the module installed:
// go test ../server-protocol/contract_test.go
package protocol_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/inthhq/inth/packages/go"
)

type fields = map[string]any

type scenario struct {
	Name, Operation string
	Input           struct {
		ExternalID       inth.ExternalID
		SubjectID        inth.SubjectID
		IdentityProvider string
		Property         *string
	}
	Request struct {
		Method, Path string
		Query        map[string]string
		Body         fields
	}
	Response struct {
		Status int
		Body   json.RawMessage
	}
	Expected struct {
		Data  fields
		Error *struct {
			Code               inth.ErrorCode
			APICode, RequestID string
		}
	}
}

func TestServerProtocol(t *testing.T) {
	if want := os.Getenv("INTH_GO_CANDIDATE"); want != "" && inth.Version != want {
		t.Fatalf("SDK reports version %s, installed %s", inth.Version, want)
	}
	data, err := os.ReadFile("cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Version int
		Cases   []scenario
	}
	if err := json.Unmarshal(data, &fixture); err != nil || fixture.Version != 1 || len(fixture.Cases) == 0 {
		t.Fatalf("invalid protocol cases: %v", err)
	}
	for _, s := range fixture.Cases {
		t.Run(s.Name, func(t *testing.T) {
			var count atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				count.Add(1)
				s.checkRequest(t, r)
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(s.Response.Status)
				_, _ = w.Write(s.Response.Body)
			}))
			defer server.Close()
			client, err := inth.New(inth.Config{ProjectURL: server.URL, SecretKey: "fixture_key"})
			if err != nil {
				t.Fatal(err)
			}
			result, err := s.call(t.Context(), client)
			if count.Load() != 1 {
				t.Fatalf("made %d requests", count.Load())
			}
			if expected := s.Expected.Error; expected != nil {
				var api *inth.APIError
				if !errors.As(err, &api) || api.Status != s.Response.Status || api.Code != expected.Code || api.APICode != expected.APICode || api.RequestID != expected.RequestID {
					t.Fatalf("error does not match case: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			encoded, err := json.Marshal(result)
			if err != nil {
				t.Fatal(err)
			}
			var got fields
			if err := json.Unmarshal(encoded, &got); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, s.Expected.Data) {
				t.Errorf("decoded response differs: got %s, want %v", encoded, s.Expected.Data)
			}
		})
	}
}

func (s scenario) checkRequest(t *testing.T, r *http.Request) {
	t.Helper()
	segments := func(path string) []string {
		parts := strings.Split(path, "/")
		for i, part := range parts {
			decoded, err := url.PathUnescape(part)
			if err != nil {
				t.Error(err)
			}
			parts[i] = decoded
		}
		return parts
	}
	if r.Method != s.Request.Method || !reflect.DeepEqual(segments(r.URL.EscapedPath()), segments(s.Request.Path)) {
		t.Error("wrong route or segment encoding")
	}
	query := url.Values{}
	for k, v := range s.Request.Query {
		query.Set(k, v)
	}
	if !reflect.DeepEqual(r.URL.Query(), query) {
		t.Errorf("query: %v, want %v", r.URL.Query(), query)
	}
	if r.Header.Get("Authorization") != "Bearer fixture_key" ||
		r.Header.Get("X-Inth-SDK") != "inth-go@"+inth.Version+"; mode=hosted" ||
		r.Header.Get("X-Inth-Version") != inth.Version || r.Header.Get("User-Agent") != "inth-go/"+inth.Version {
		t.Error("wrong project authentication or SDK version")
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		t.Error(err)
	}
	if s.Request.Body == nil {
		if len(body) != 0 || r.Header.Get("Content-Type") != "" {
			t.Error("unexpected body")
		}
		return
	}
	var got fields
	if r.Header.Get("Content-Type") != "application/json" || json.Unmarshal(body, &got) != nil || !reflect.DeepEqual(got, s.Request.Body) {
		t.Errorf("body: %v, want %v", got, s.Request.Body)
	}
}

func (s scenario) call(ctx context.Context, c *inth.Client) (fields, error) {
	input := s.Input
	switch s.Operation {
	case "checkConsent":
		scope := inth.AllProperties()
		if input.Property != nil {
			scope = inth.Property(*input.Property)
		}
		consent, err := c.CheckConsent(ctx, input.ExternalID, scope)
		if err != nil && len(consent.Categories()) > 0 {
			return nil, errors.New("malformed response returned decisions")
		}
		return consentData(consent), err
	case "createIdentityToken":
		token, err := c.CreateIdentityToken(ctx, inth.Identity{ExternalID: input.ExternalID, IdentityProvider: input.IdentityProvider})
		return fields{"token": token.Token(), "expiresAt": token.ExpiresAt.Format(time.RFC3339Nano)}, err
	case "identify":
		link, err := c.Identify(ctx, inth.IdentifyParams{ExternalID: input.ExternalID, SubjectID: input.SubjectID, IdentityProvider: input.IdentityProvider})
		return fields{"subjectId": link.SubjectID, "externalId": link.ExternalID, "verifiedBy": link.VerifiedBy}, err
	default:
		return nil, errors.New("unknown operation")
	}
}

// Convert the public result back to the language-neutral units in the cases.
func consentData(c inth.Consent) fields {
	categories, choices, vendors := fields{}, fields{}, fields{}
	for k, v := range c.Categories() {
		categories[k] = v == inth.Granted
	}
	for k, v := range c.Sync.Choices {
		basis := fields{"kind": v.Basis.Kind}
		if v.Basis.Fingerprint != "" {
			basis["fingerprint"] = v.Basis.Fingerprint
		}
		if v.Basis.MaterialFingerprint != "" {
			basis["materialFingerprint"] = v.Basis.MaterialFingerprint
		}
		choice := fields{"value": v.Value, "basis": basis, "confirmedAt": v.ConfirmedAt.UnixMilli()}
		if v.ExpiresAt != nil {
			choice["expiresAt"] = v.ExpiresAt.UnixMilli()
		}
		choices[k] = choice
	}
	for k, v := range c.Sync.Vendors {
		vendors[k] = fields{"confirmedAt": v.ConfirmedAt.UnixMilli(), "value": v.Value}
	}
	snapshot := fields{"choices": choices, "vendors": vendors, "checkedAt": c.Sync.CheckedAt.UnixMilli(), "externalId": c.Sync.ExternalID, "optOut": nil}
	if c.Sync.OptIn != nil {
		optIn := fields{}
		for k, v := range c.Sync.OptIn {
			optIn[k] = v.UnixMilli()
		}
		snapshot["optIn"] = optIn
	}
	if o := c.Sync.OptOut; o != nil {
		snapshot["optOut"] = fields{"method": o.Method, "recordedAt": o.RecordedAt.UnixMilli(), "rights": o.Rights}
	}
	data := fields{"categories": categories, "sync": snapshot, "optOut": nil}
	if o := c.OptOut; o != nil {
		data["optOut"] = fields{"advertising": o.Advertising, "sale": o.Sale, "limitSensitive": o.LimitSensitive, "recordedAt": o.RecordedAt.UnixMilli(), "rights": o.Rights}
	}
	return data
}
