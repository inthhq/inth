// #region docs:session

package main

import (
	"encoding/json"
	"net/http"

	"github.com/inthhq/inth/packages/go"
)

// Supply your application's verified session lookup. Never trust an account
// ID from a query parameter or request body. The browser passes user to Inth.
func sessionHandler(client *inth.Client, signedIn func(*http.Request) (inth.ExternalID, bool), report func(error)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Content-Type", "application/json")
		var user map[string]string
		if account, ok := signedIn(r); ok {
			user = map[string]string{"externalId": string(account)}
			token, err := client.CreateIdentityToken(r.Context(), inth.Identity{ExternalID: account})
			if err != nil {
				report(err) // Sign-in still succeeds without a verified device link.
			} else {
				user["identityToken"] = token.Token()
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"user": user})
	})
}

// #endregion docs:session
