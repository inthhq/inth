package inth_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"

	"github.com/inthhq/inth/packages/go"
)

// The examples supply local responses. In a service, call inth.NewFromEnv
// once at startup and pass the request or worker context to each method.
func exampleClient(response string) (*inth.Client, func()) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, response)
	}))
	client, err := inth.New(inth.Config{ProjectURL: server.URL, SecretKey: "example"})
	if err != nil {
		server.Close()
		panic(err)
	}
	return client, server.Close
}

func ExampleClient_CheckConsent() {
	client, closeServer := exampleClient(`{
		"categories": {"analytics": true, "marketing": false, "heatmaps": true},
		"optOut": null,
		"sync": {"externalId": "account", "checkedAt": 1, "choices": {}, "vendors": {}, "optOut": null}
	}`)
	defer closeServer()

	account := inth.ExternalID("account")
	scope := inth.Property("shop.example.com")
	consent, err := client.CheckConsent(context.Background(), account, scope)
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(consent.Category(inth.Analytics))
	fmt.Println(consent.Category(inth.Marketing))
	fmt.Println(consent.Category(inth.Experience))
	fmt.Println(consent.CustomCategory("heatmaps"))
	// Output:
	// granted
	// denied
	// unspecified
	// granted
}

func ExampleClient_CreateIdentityToken() {
	client, closeServer := exampleClient(`{"token":"example","expiresAt":"2030-01-01T12:00:00Z"}`)
	defer closeServer()

	// Obtain the account from the authenticated session.
	proof, err := client.CreateIdentityToken(context.Background(), inth.Identity{ExternalID: "account"})
	if err != nil {
		fmt.Println(err)
		return
	}
	// Return proof.Token() only to this user's app in a private, no-store response.
	fmt.Println(proof.ExpiresAt.UTC())
	// Output: 2030-01-01 12:00:00 +0000 UTC
}

func ExampleClient_Identify() {
	client, closeServer := exampleClient(`{
		"externalId": "account", "subjectId": "ea5ad07c-7d5d-477c-a6b6-4de5293179a9",
		"verifiedBy": "secret_key"
	}`)
	defer closeServer()

	link, err := client.Identify(context.Background(), inth.IdentifyParams{
		ExternalID: "account",
		SubjectID:  "trusted-device",
	})
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(link.VerifiedBy)
	// Output: secret_key
}

func ExampleAPIError() {
	client, closeServer := exampleClient(`{}`)
	defer closeServer()

	_, err := client.CheckConsent(context.Background(), "account", inth.Property("https://shop.example.com"))
	var api *inth.APIError
	if errors.As(err, &api) {
		fmt.Println(api.Code, api.Retryable)
	}
	// Output: invalid_request false
}
