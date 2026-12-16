---
name: inth-go
description: Link an authenticated session and check consent before a Go worker sends an event.
---

# Inth on a Go server

Read [README.md](README.md) from the installed module for the offline command. Inspect [example_test.go](example_test.go) or run `go doc github.com/inthhq/inth/packages/go Client`. Keep the existing version. The SDK needs Go alone.

1. Create a shared client with `inth.NewFromEnv()` using server-only `INTH_PROJECT_URL` and `INTH_SECRET_KEY`, or inject `inth.New(inth.Config{...})`. Handle configuration errors. Never print secrets or request them in chat.
2. Use `inth.ExternalID` for a verified session account. With a trusted `inth.SubjectID`, call `client.Identify(ctx, inth.IdentifyParams{ExternalID: account, SubjectID: device})`. If the app holds its own subject ID and can consume proof, use `client.CreateIdentityToken(ctx, inth.Identity{ExternalID: account})`. Send `externalId` and the `identityToken` from `proof.Token()` to that app with `Cache-Control: private, no-store`. Renew from the session and clear identity at logout. Skip linking for anonymous sessions and when neither path applies. Preserve the sign-in contract and keep sign-in working if linking fails.
3. Keep the account and original host or app ID on the job. At delivery call `client.CheckConsent(ctx, account, inth.Property(host))`. Use `inth.AllProperties()` only for project-wide questions. Return an error without sending if the call fails. Inspect `*inth.APIError` with `errors.As`.
4. Record only when `consent.Category(inth.Analytics) == inth.Granted`. Keep `inth.Denied` distinct from `inth.Unspecified`. Use `CustomCategory` for project keys. The service resolves policy and expiry.
5. Run `go test ./...` in the service. Verify the recorder runs once for a grant, never for refusal, absence, withdrawal after enqueue, invalid data or timeout. Verify account isolation and sign-in on link failure.
