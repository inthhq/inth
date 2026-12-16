package inth_test

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/inthhq/inth/packages/go"
)

const deviceID = "0193e5a8-6f00-7c3a-8a1b-5d2e7f9a0b1c"
const linked = `{"externalId":"account","subjectId":"` + deviceID + `","verifiedBy":"secret_key"}`

func TestIdentityInputs(t *testing.T) {
	client := inject(t, func(*http.Request) (*http.Response, error) { t.Fatal("sent an invalid identity"); return nil, nil })
	for _, id := range []inth.Identity{{}, {ExternalID: "\xff"}, {ExternalID: "a", IdentityProvider: "\xff"}, {ExternalID: "a", IdentityProvider: " "}} {
		_, err := client.CreateIdentityToken(t.Context(), id)
		apiError(t, err, inth.InvalidRequest)
		_, err = client.Identify(t.Context(), inth.IdentifyParams{ExternalID: id.ExternalID, SubjectID: "device", IdentityProvider: id.IdentityProvider})
		apiError(t, err, inth.InvalidRequest)
	}
	for _, subject := range []string{"", ".", "..", "\n", "a\x00b", "\u0080", "\xff", strings.Repeat("x", 256), strings.Repeat("😀", 128)} {
		_, err := client.Identify(t.Context(), inth.IdentifyParams{ExternalID: "a", SubjectID: inth.SubjectID(subject)})
		apiError(t, err, inth.InvalidRequest)
	}
}

func TestToken(t *testing.T) {
	calls := 0
	client := inject(t, func(r *http.Request) (*http.Response, error) {
		calls++
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["identityProvider"] != "workos" || body["externalId"] != "account" {
			t.Fatal("wrong identity")
		}
		if calls == 1 {
			return reply(200, `{"token":"token_X","expiresAt":"2026-12-16T12:00:00.123Z"}`), nil
		}
		return reply(503, ""), nil
	})
	identity := inth.Identity{ExternalID: "account", IdentityProvider: "workos"}
	token, err := client.CreateIdentityToken(t.Context(), identity)
	if err != nil || token.Token() != "token_X" || !token.ExpiresAt.Equal(time.Date(2026, 12, 16, 12, 0, 0, 123000000, time.UTC)) {
		t.Fatalf("unexpected token, err %v", err)
	}
	safeToLog(t, token, "token_X", key)
	again, err := client.CreateIdentityToken(t.Context(), identity)
	if apiError(t, err, inth.ServerError).Retryable || again.Token() != "" || calls != 2 {
		t.Fatal("token reused or creation replayed")
	}
}

func TestMalformedIdentityResponse(t *testing.T) {
	for _, body := range []string{`{"token":"token_X","expiresAt":"later"}`, `{"token":"","expiresAt":"2026-12-16T12:00:00Z"}`, `{"token":"token_X","expiresAt":null}`} {
		c := inject(t, func(*http.Request) (*http.Response, error) { return reply(200, body), nil })
		token, err := c.CreateIdentityToken(t.Context(), inth.Identity{ExternalID: "account"})
		apiError(t, err, inth.UnexpectedResponse)
		safeToLog(t, err, "token_X", "later")
		if token.Token() != "" {
			t.Fatal("malformed response yielded a token")
		}
	}
	for _, body := range []string{strings.Replace(linked, "account", "other", 1), strings.Replace(linked, "secret_key", "none", 1), strings.Replace(linked, deviceID, "not-a-uuid", 1)} {
		c := inject(t, func(*http.Request) (*http.Response, error) { return reply(200, body), nil })
		link, err := c.Identify(t.Context(), inth.IdentifyParams{ExternalID: "account", SubjectID: "sub_x"})
		apiError(t, err, inth.UnexpectedResponse)
		if link.SubjectID != "" {
			t.Fatal("malformed response yielded a link")
		}
	}
}

func TestRepeatLink(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var bodies []string
		client := inject(t, func(r *http.Request) (*http.Response, error) {
			body, err := io.ReadAll(r.Body)
			if err != nil {
				t.Fatal(err)
			}
			bodies = append(bodies, string(body))
			if len(bodies) == 1 {
				return nil, io.ErrUnexpectedEOF
			}
			return reply(200, linked), nil
		})
		params := inth.IdentifyParams{ExternalID: "account", SubjectID: "sub_old"}
		for range 2 {
			link, err := client.Identify(t.Context(), params)
			if err != nil || link.SubjectID != deviceID || link.VerifiedBy != inth.VerifiedBySecretKey {
				t.Fatalf("unexpected link, err %v", err)
			}
		}
		if len(bodies) != 3 || bodies[0] != bodies[1] || bodies[1] != bodies[2] || bodies[0] == "" {
			t.Fatal("expected the same link after an interrupted response")
		}
	})
}
