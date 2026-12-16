package inth_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/inthhq/inth/packages/go"
)

func TestScope(t *testing.T) {
	calls := 0
	client := inject(t, func(r *http.Request) (*http.Response, error) {
		calls++
		if calls == 1 && r.URL.Query().Get("property") != "com.example_app.android-1" {
			t.Error("app property missing")
		}
		if calls == 2 && r.URL.Query().Has("property") {
			t.Error("unexpected property")
		}
		return reply(200, valid), nil
	})
	for _, scope := range []inth.Scope{{}, inth.Property(""), inth.Property(" "), inth.Property("*"), inth.Property("example."), inth.Property(".example"), inth.Property("a..b"), inth.Property("a:443"), inth.Property("Shop.example"), inth.Property("https://a.b"), inth.Property("x/y"), inth.Property(strings.Repeat("a", 254))} {
		_, err := client.CheckConsent(t.Context(), "account", scope)
		apiError(t, err, inth.InvalidRequest)
	}
	for _, id := range []inth.ExternalID{"", "\xff", "\x00"} {
		_, err := client.CheckConsent(t.Context(), id, inth.AllProperties())
		apiError(t, err, inth.InvalidRequest)
	}
	if calls != 0 {
		t.Fatal("invalid input reached the network")
	}
	for _, scope := range []inth.Scope{inth.Property("com.example_app.android-1"), inth.AllProperties()} {
		if _, err := client.CheckConsent(t.Context(), "account", scope); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 2 {
		t.Fatalf("got %d requests", calls)
	}
}

func TestFreshDecision(t *testing.T) {
	calls := 0
	client := inject(t, func(r *http.Request) (*http.Response, error) {
		calls++
		categories := []string{`{"analytics":true,"marketing":false,"experience":true,"functionality":false,"custom":true,"constructor":false}`, `{"analytics":false}`, `{}`}
		return reply(200, strings.Replace(valid, `{"analytics":true}`, categories[calls-1], 1)), nil
	})
	for i, want := range []inth.Decision{inth.Granted, inth.Denied, inth.Unspecified} {
		consent, err := client.CheckConsent(t.Context(), "account", inth.Property("shop.example.com"))
		if err != nil || consent.Category(inth.Analytics) != want {
			t.Fatalf("check %d: got %v, err %v", i, consent.Category(inth.Analytics), err)
		}
		if i == 0 {
			if consent.Category(inth.Marketing) != inth.Denied || consent.Category(inth.Experience) != inth.Granted || consent.Category(inth.Functionality) != inth.Denied || consent.CustomCategory("custom") != inth.Granted || consent.CustomCategory("constructor") != inth.Denied || consent.CustomCategory("missing") != inth.Unspecified {
				t.Fatal("category answers lost")
			}
			clear(consent.Categories())
			if consent.Category(inth.Analytics) != inth.Granted {
				t.Fatal("caller mutated the result through Categories")
			}
		}
		if !consent.Sync.CheckedAt.Equal(time.UnixMilli(1)) {
			t.Fatal("incorrect timestamp")
		}
	}
}

func TestEscapedConsentFields(t *testing.T) {
	const body = ` {
        "extra": [{"nested": [",}", "a\\"], "key": "a\"b"}],
        "categ\u006fries" : { "a},\"b" : true, "analytics": false },
        "optOut": null,
        "sync": {
            "checkedAt": 1, "externalId": "account", "optOut": null, "choices": {},
            "vendors": { "a},\"b": {"value": true, "more": [{}, []], "confirmedAt": 42} }
        }
    } `
	client := inject(t, func(*http.Request) (*http.Response, error) { return reply(200, body), nil })
	result, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
	if err != nil {
		t.Fatal(err)
	}
	const name = `a},"b`
	vendor := result.Sync.Vendors[name]
	if result.Category(inth.Analytics) != inth.Denied || result.CustomCategory(name) != inth.Granted ||
		!vendor.Value || vendor.ConfirmedAt.UnixMilli() != 42 {
		t.Fatal("lost or misread fields around escaped names and nested values")
	}
}

func TestInvalidConsentReturnsNoGrants(t *testing.T) {
	for _, tc := range []struct{ name, from, to string }{
		{"other account", `"account"`, `"another"`},
		{"wrong case", `"categories"`, `"Categories"`},
		{"duplicate", `"analytics":true`, `"analytics":false,"analytics":true`},
		{"escaped duplicate", `"analytics":true`, `"analytics":false,"\u0061nalytics":true`},
		{"invalid UTF-8", `"analytics":true`, "\"analytics\":true,\"\xff\":true"},
		{"null category", `"analytics":true`, `"analytics":true,"other":null`},
		{"string category", `"analytics":true`, `"analytics":"true"`},
		{"null snapshot", `"choices":{}`, `"choices":null`},
		{"missing snapshot optOut", `"optOut":null,"vendors"`, `"vendors"`},
		{"invalid vendor", `"vendors":{}`, `"vendors":{"a":{"confirmedAt":1,"value":null}}`},
		{"null optIn time", `"vendors":{}`, `"vendors":{},"optIn":{"sale":null}`},
		{"negative timestamp", `"checkedAt":1`, `"checkedAt":-1`},
		{"fractional timestamp", `"checkedAt":1`, `"checkedAt":1.5`},
		{"huge timestamp", `"checkedAt":1`, `"checkedAt":8640000000000001`},
		{"null expiry", `"choices":{}`, `"choices":{"a":{"basis":{"kind":"legacy-v2"},"confirmedAt":1,"value":true,"expiresAt":null}}`},
		{"invalid basis", `"choices":{}`, `"choices":{"a":{"basis":{"kind":"choice-v1","fingerprint":""},"confirmedAt":1,"value":true}}`},
		{"malformed opt-out", `"optOut":null`, `"optOut":{"sale":true,"rights":[null],"advertising":false,"limitSensitive":false,"recordedAt":1}`},
		{"trailing JSON", valid, valid + "{}"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := strings.Replace(valid, tc.from, tc.to, 1)
			client := inject(t, func(r *http.Request) (*http.Response, error) { return reply(200, body), nil })
			result, err := client.CheckConsent(t.Context(), "account", inth.AllProperties())
			apiError(t, err, inth.UnexpectedResponse)
			if len(result.Categories()) != 0 || result.Category(inth.Analytics) != inth.Unspecified {
				t.Fatal("grant escaped a malformed response")
			}
		})
	}
}

func TestConcurrentAccounts(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("externalId")
		_ = json.NewEncoder(w).Encode(map[string]any{"categories": map[string]bool{id: true}, "optOut": nil, "sync": map[string]any{"externalId": id, "checkedAt": 1, "choices": map[string]any{}, "optOut": nil, "vendors": map[string]any{}}})
	}))
	defer server.Close()
	client := newClient(t, inth.Config{ProjectURL: server.URL, SecretKey: key})
	var group sync.WaitGroup
	for i := range 32 {
		group.Go(func() {
			id := fmt.Sprintf("客 %d+&?", i)
			consent, err := client.CheckConsent(t.Context(), inth.ExternalID(id), inth.AllProperties())
			if err != nil || string(consent.Sync.ExternalID) != id || consent.CustomCategory(id) != inth.Granted || len(consent.Categories()) != 1 {
				t.Errorf("wrong account result, err %v", err)
			}
		})
	}
	group.Wait()
}

func BenchmarkCheckConsent(b *testing.B) {
	for _, count := range []int{1, 100, 500} {
		b.Run(fmt.Sprintf("%d_vendors", count), func(b *testing.B) {
			vendors := make(map[string]any, count)
			for i := range count {
				vendors[fmt.Sprintf("vendor-%03d", i)] = map[string]any{"value": i%2 == 0, "confirmedAt": 1763467100000}
			}
			data, err := json.Marshal(vendors)
			if err != nil {
				b.Fatal(err)
			}
			body := strings.Replace(valid, `"vendors":{}`, `"vendors":`+string(data), 1)
			client := inject(b, func(*http.Request) (*http.Response, error) { return reply(200, body), nil })
			b.ReportAllocs()
			for b.Loop() {
				result, err := client.CheckConsent(b.Context(), "account", inth.Property("shop.example.com"))
				if err != nil || result.Category(inth.Analytics) != inth.Granted || len(result.Sync.Vendors) != count {
					b.Fatalf("invalid consent or vendor count, error %v", err)
				}
			}
		})
	}
}
