package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/inthhq/inth/packages/go"
)

func localClient(t *testing.T, h http.HandlerFunc) *inth.Client {
	t.Helper()
	server := httptest.NewServer(h)
	t.Cleanup(server.Close)
	client, err := inth.New(inth.Config{ProjectURL: server.URL, SecretKey: "offline_key", MaxAttempts: 1})
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func TestWorker(t *testing.T) {
	for _, tc := range []struct {
		name, answer string
		status, want int
		failed       bool
	}{
		{"granted", `{"analytics":true}`, 200, 1, false},
		{"denied", `{"analytics":false}`, 200, 0, false},
		{"no answer", `{}`, 200, 0, false},
		{"expired analytics", `{"marketing":true}`, 200, 0, false},
		{"malformed", `{"analytics":true,"other":null}`, 200, 0, true},
		{"unavailable", `{"analytics":true}`, 503, 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := localClient(t, func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Query().Get("property") != "original.example" || r.URL.Query().Get("externalId") != "account" {
					t.Error("wrong account or property")
				}
				w.WriteHeader(tc.status)
				fmt.Fprintf(w, `{"categories":%s,"optOut":null,"sync":{"externalId":"account","checkedAt":1,"choices":{},"vendors":{},"optOut":null}}`, tc.answer)
			})
			sent := 0
			job := Event{Account: "account", Property: "original.example"}
			err := process(t.Context(), client, job, func(context.Context, Event) error { sent++; return nil })
			if sent != tc.want || (err != nil) != tc.failed {
				t.Fatalf("deliveries %d, error %v", sent, err)
			}
		})
	}
}

type stalledTransport struct{}

func (stalledTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	<-r.Context().Done()
	return nil, r.Context().Err()
}

func TestWorkerTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		client, err := inth.New(inth.Config{
			ProjectURL: "https://project.example.test", SecretKey: "offline_key",
			HTTPClient: &http.Client{Transport: stalledTransport{}}, Timeout: time.Second,
		})
		if err != nil {
			t.Fatal(err)
		}
		sent := 0
		job := Event{Account: "account", Property: "original.example"}
		err = process(t.Context(), client, job, func(context.Context, Event) error { sent++; return nil })
		if !errors.Is(err, context.DeadlineExceeded) || sent != 0 {
			t.Fatalf("deliveries %d, error %v", sent, err)
		}
	})
}

func TestWithdrawal(t *testing.T) {
	var granted atomic.Bool
	granted.Store(true)
	client := localClient(t, func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"categories":{"analytics":%t},"optOut":null,"sync":{"externalId":"account","checkedAt":1,"choices":{},"vendors":{},"optOut":null}}`, granted.Load())
	})
	consent, err := client.CheckConsent(t.Context(), "account", inth.Property("shop.example.com"))
	if err != nil || consent.Category(inth.Analytics) != inth.Granted {
		t.Fatal("no initial grant")
	}
	queued := Event{Account: "account", Property: "shop.example.com"}
	granted.Store(false)
	if err := process(t.Context(), client, queued, func(context.Context, Event) error { return errors.New("sent after withdrawal") }); err != nil {
		t.Fatal(err)
	}
}

func TestSession(t *testing.T) {
	var minted atomic.Int32
	client := localClient(t, func(w http.ResponseWriter, r *http.Request) {
		minted.Add(1)
		var input inth.Identity
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
		}
		if input.ExternalID == "disabled" {
			w.WriteHeader(404)
			fmt.Fprint(w, `{"error":{"code":"identity_tokens_disabled"}}`)
			return
		}
		fmt.Fprintf(w, `{"token":"proof-%s","expiresAt":"2030-01-01T00:00:00Z"}`, input.ExternalID)
	})
	type sessionKey struct{}
	var failures atomic.Int32
	handler := sessionHandler(client, func(r *http.Request) (inth.ExternalID, bool) {
		id, ok := r.Context().Value(sessionKey{}).(inth.ExternalID)
		return id, ok
	}, func(err error) {
		var api *inth.APIError
		if !errors.As(err, &api) || api.APICode != "identity_tokens_disabled" {
			t.Errorf("unexpected error: %v", err)
		}
		failures.Add(1)
	})
	var group sync.WaitGroup
	for _, account := range []inth.ExternalID{"", "one", "two", "disabled"} {
		group.Go(func() {
			req := httptest.NewRequest("GET", "/session?externalId=somebody_else", nil)
			if account != "" {
				req = req.WithContext(context.WithValue(req.Context(), sessionKey{}, account))
			}
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != 200 || rec.Header().Get("Cache-Control") != "private, no-store" || strings.Contains(rec.Body.String(), "offline_key") {
				t.Error("unsafe or unavailable session")
			}
			var body struct{ User map[string]string }
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Error(err)
				return
			}
			if account == "" {
				if body.User != nil {
					t.Error("signed-out user")
				}
				return
			}
			if body.User["externalId"] != string(account) {
				t.Error("wrong session")
			}
			if account == "disabled" {
				if len(body.User) != 1 {
					t.Error("claimed identity despite failure")
				}
			} else if len(body.User) != 2 || body.User["identityToken"] != "proof-"+string(account) {
				t.Error("token from another session")
			}
		})
	}
	group.Wait()
	if minted.Load() != 3 || failures.Load() != 1 {
		t.Fatalf("minted %d, failures %d", minted.Load(), failures.Load())
	}
}
