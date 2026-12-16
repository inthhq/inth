package inth_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/inthhq/inth/packages/go"
)

const key = "synthetic_project_secret"
const valid = `{"categories":{"analytics":true},"optOut":null,"sync":{"checkedAt":1,"choices":{},"externalId":"account","optOut":null,"vendors":{}}}`

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func newClient(t testing.TB, cfg inth.Config) *inth.Client {
	t.Helper()
	client, err := inth.New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func inject(t testing.TB, rt transport) *inth.Client {
	t.Helper()
	return newClient(t, inth.Config{ProjectURL: "https://project.example.test", SecretKey: key, HTTPClient: &http.Client{Transport: rt}})
}

func reply(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}
}

func apiError(t *testing.T, err error, code inth.ErrorCode) *inth.APIError {
	t.Helper()
	var api *inth.APIError
	if !errors.As(err, &api) || api.Code != code {
		t.Fatalf("want APIError %q, got %v", code, err)
	}
	return api
}

func safeToLog(t *testing.T, obj any, private ...string) {
	t.Helper()
	data, err := json.Marshal(obj)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []string{fmt.Sprint(obj), fmt.Sprintf("%+v", obj), fmt.Sprintf("%#v", obj), string(data)} {
		for _, p := range private {
			if strings.Contains(s, p) {
				t.Fatalf("sensitive value in diagnostic (%T)", obj)
			}
		}
	}
}

func TestConfig(t *testing.T) {
	t.Setenv("INTH_PROJECT_URL", "https://project.example.test")
	t.Setenv("INTH_SECRET_KEY", key)
	if _, err := inth.NewFromEnv(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("INTH_SECRET_KEY", "")
	if _, err := inth.NewFromEnv(); err == nil {
		t.Fatal("missing key accepted")
	}
	for _, base := range []string{"", "https:", "https://:443", "http://example.test", "https://bad:99999", "https://host/?", "https://host/#", "https://user:pass@host", "http://localhost.example.test", "not a URL"} {
		_, err := inth.New(inth.Config{ProjectURL: base, SecretKey: key})
		apiError(t, err, inth.InvalidRequest)
		safeToLog(t, err, key, "user:pass", "host/", "https:")
	}
	const base = "https://project.example.test"
	for _, cfg := range []inth.Config{
		{ProjectURL: base}, {ProjectURL: base, SecretKey: "  "}, {ProjectURL: base, SecretKey: "bad\nheader"},
		{ProjectURL: base, SecretKey: key, Timeout: -time.Second},
		{ProjectURL: base, SecretKey: key, MaxAttempts: -1},
		{ProjectURL: base, SecretKey: key, MaxAttempts: 6},
	} {
		_, err := inth.New(cfg)
		apiError(t, err, inth.InvalidRequest)
	}
}

func TestRedirect(t *testing.T) {
	var hits atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits.Add(1) }))
	defer target.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.EscapedPath() != "/tenant/a%2Fb/v1/consent/check" || r.Header.Get("Authorization") != "Bearer "+key {
			t.Error("base path or authorization changed")
		}
		http.Redirect(w, r, target.URL, http.StatusTemporaryRedirect)
	}))
	defer source.Close()
	original := &http.Client{}
	cfg := inth.Config{ProjectURL: source.URL + "/tenant/a%2Fb/", SecretKey: key, HTTPClient: original}
	client := newClient(t, cfg)
	safeToLog(t, cfg, key, source.URL)
	safeToLog(t, *client, key, source.URL)
	_, err := client.CheckConsent(t.Context(), "private_id", inth.AllProperties())
	apiError(t, err, inth.UnexpectedResponse)
	if original.CheckRedirect != nil || hits.Load() != 0 {
		t.Fatal("client mutated or redirect followed")
	}
	safeToLog(t, err, key, "private_id", source.URL, target.URL)
}

func TestStalledBody(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Request-ID", "stalled")
		w.WriteHeader(200)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}))
	defer server.Close()
	client := newClient(t, inth.Config{ProjectURL: server.URL, SecretKey: key, Timeout: 150 * time.Millisecond})
	result, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
	if !errors.Is(err, context.DeadlineExceeded) || result.Category(inth.Analytics) == inth.Granted {
		t.Fatalf("stalled request: %v", err)
	}
	api := apiError(t, err, inth.Timeout)
	if api.Status != 200 || api.RequestID != "stalled" {
		t.Fatal("lost headers while waiting for the response body")
	}
}

func TestTokenTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		client := inject(t, func(req *http.Request) (*http.Response, error) {
			<-req.Context().Done()
			return nil, req.Context().Err()
		})
		_, err := client.CreateIdentityToken(t.Context(), inth.Identity{ExternalID: "account"})
		if apiError(t, err, inth.Timeout).Retryable || !errors.Is(err, context.DeadlineExceeded) {
			t.Fatal("token timeout suggested replaying the request or lost its deadline")
		}
	})
}

func TestRefusalFieldsAreIndependent(t *testing.T) {
	for _, body := range []string{
		`{"error":"private text","code":"future_code","requestId":"trace"}`,
		`{"code":42,"error":{"code":"future_code"},"requestId":"trace"}`,
		`{"cause":{"code":"future_code"},"code":"other","error":{"code":"wrong"},"requestId":"trace"}`,
	} {
		client := inject(t, func(*http.Request) (*http.Response, error) { return reply(400, body), nil })
		_, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
		api := apiError(t, err, inth.InvalidRequest)
		if api.APICode != "future_code" || api.RequestID != "trace" {
			t.Errorf("lost code or request ID for %s", body)
		}
		safeToLog(t, err, "private text", "trace", "future_code")
	}
}

func TestRetryBudget(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		attempts := 0
		client := inject(t, func(r *http.Request) (*http.Response, error) {
			attempts++
			switch attempts {
			case 1:
				res := reply(429, "")
				res.Header.Set("Retry-After", "2")
				return res, nil
			case 2:
				res := reply(503, "")
				res.Header.Set("Retry-After", time.Now().Add(time.Second).UTC().Format(http.TimeFormat))
				return res, nil
			default:
				return reply(200, valid), nil
			}
		})
		result, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
		if err != nil || result.Category(inth.Analytics) != inth.Granted || attempts != 3 || time.Since(start) != 3*time.Second {
			t.Fatalf("attempts %d, elapsed %s, err %v", attempts, time.Since(start), err)
		}
	})
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		attempts := 0
		client := inject(t, func(r *http.Request) (*http.Response, error) {
			attempts++
			res := reply(429, `{"error":{"code":"new_reason","message":"private_account"}}`)
			res.Header.Set("Retry-After", "120")
			return res, nil
		})
		_, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
		api := apiError(t, err, inth.RateLimited)
		if api.RetryAfter != 2*time.Minute || !api.Retryable || api.APICode != "new_reason" || attempts != 1 || time.Since(start) != 0 {
			t.Fatalf("ignored long Retry-After: %v", api)
		}
	})
}

func TestCancelDuringBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		calls := 0
		client := inject(t, func(r *http.Request) (*http.Response, error) {
			calls++
			res := reply(503, "")
			res.Header.Set("Retry-After", "3")
			return res, nil
		})
		go func() { time.Sleep(time.Second); cancel() }()
		_, err := client.CheckConsent(ctx, "account", inth.AllProperties())
		if !errors.Is(err, context.Canceled) || calls != 1 {
			t.Fatalf("got %v and %d attempts", err, calls)
		}
		apiError(t, err, inth.Aborted)
	})
}

func TestRefusalAndRedaction(t *testing.T) {
	calls := 0
	client := inject(t, func(r *http.Request) (*http.Response, error) {
		calls++
		res := reply(401, `{"error":{"code":"key_expired","message":"Bearer synthetic_project_secret token_X"},"requestId":"body-id"}`)
		res.Header.Set("X-Request-ID", "req_test")
		return res, nil
	})
	_, err := client.CheckConsent(t.Context(), "private_id", inth.Property("shop.example.com"))
	api := apiError(t, fmt.Errorf("job: %w", err), inth.Unauthorized)
	if calls != 1 || api.Status != 401 || api.RequestID != "req_test" || api.APICode != "key_expired" || api.Retryable {
		t.Fatalf("lost refusal details: %v", api)
	}
	safeToLog(t, err, key, "private_id", "Bearer", "token_X", "externalId", "?", "req_test")
	client = inject(t, func(r *http.Request) (*http.Response, error) {
		return nil, fmt.Errorf("cannot reach %s: %s", r.URL, r.Header.Get("Authorization"))
	})
	_, err = client.CheckConsent(t.Context(), "private_id", inth.AllProperties())
	apiError(t, err, inth.NetworkError)
	safeToLog(t, err, key, "private_id", "Bearer", "externalId", "https://")
}

func TestOversizedResponse(t *testing.T) {
	client := inject(t, func(r *http.Request) (*http.Response, error) {
		return reply(200, valid+strings.Repeat(" ", 2<<20)), nil
	})
	consent, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
	apiError(t, err, inth.UnexpectedResponse)
	if consent.Category(inth.Analytics) != inth.Unspecified {
		t.Fatal("used a partial response")
	}
}
