# Inth for Go

Check an account's current consent before a worker records an event. Link a browser or app when the person signs in. The package name is `inth`. It uses the standard library and supports Go 1.26 and 1.27.

## Run the worker offline

From a source checkout, run `go run ./examples/worker` in `packages/go`. The example starts its own test server. You need Go alone, with no project, key, CLI or Node.js.

To try the v0.1.0 candidate in an empty directory, use a module proxy that contains the candidate. The public proxy can serve this version once its release tag exists. Skip the first two commands in a module that already depends on Inth.

```sh
go mod init example.org/worker
go get github.com/inthhq/inth/packages/go@v0.1.0
go run github.com/inthhq/inth/packages/go/examples/worker
```

After the download, try the last command with `GOPROXY=off`. It prints

```text
Granted. Total recorded: 1
Withdrawn. Total recorded: 1
```

The [worker](examples/worker/main.go) queues two events. The person withdraws after the first delivery. The second check sees a refusal and the count stays at one. [The tests](examples/worker/main_test.go) also cover missing answers and unavailable or malformed responses.

## Use your project

Set `INTH_PROJECT_URL` to the project's HTTPS URL and `INTH_SECRET_KEY` in your server's secret store. Keep the key out of source, browser bundles, logs and chat. Call `inth.NewFromEnv()` once at startup, handle its error and share the client across requests. For explicit configuration use `inth.New(inth.Config{ProjectURL: projectURL, SecretKey: key})`.

1. Take the account ID from your verified session. Convert it to `inth.ExternalID`. A device has a separate `inth.SubjectID`.
2. For an app that knows its own device, use the [session handler](examples/worker/session.go). Call `client.CreateIdentityToken(ctx, inth.Identity{ExternalID: account})`. Return `externalId` and `identityToken` from `proof.Token()` only to that signed-in user, with `Cache-Control: private, no-store`. Pass both to the app's Inth SDK. Use the same optional `identityProvider` on both sides. Mint fresh proof from the session on `onIdentityTokenExpired`. Clear the app's identity on sign-out with `identify(null)` on web or `logout` on native.
3. If you already have a trusted device ID, use `client.Identify(ctx, inth.IdentifyParams{ExternalID: account, SubjectID: device})` instead. Keep the canonical `link.SubjectID` on success. Never guess a device ID or parse consent cookies. If you have no trusted ID and no app to consume proof, skip linking. A failed link must leave sign-in working.
4. Save the account and original property with each job. Immediately before delivery, call `client.CheckConsent(ctx, account, inth.Property(host))`. Use the lowercase host or app ID without scheme, port or path. Choose `inth.AllProperties()` only for an intentional project-wide check.
5. Check `err` first. Send opt-in analytics only when `consent.Category(inth.Analytics) == inth.Granted`. Skip `inth.Denied` and `inth.Unspecified` (no current answer). Look up project keys with `consent.CustomCategory("heatmaps")`. Let Inth apply expiry and policy. Account-wide opt-outs are in `consent.OptOut`. Check email subscription separately.

Pass the request or job context. Use `errors.Is` for `context.Canceled` and `context.DeadlineExceeded`, and `errors.As(err, &api)` with `var api *inth.APIError` for `Code`, `Status`, `APICode`, `RequestID`, `Retryable` and `RetryAfter`. Leave the event unsent on any failure. For `identity_tokens_disabled`, check the project's token settings. For a missing answer, check the account link and the property's exact spelling.

## Read the installed version

```sh
go list -m -f '{{.Dir}}' github.com/inthhq/inth/packages/go
go doc github.com/inthhq/inth/packages/go Client.CheckConsent
go test github.com/inthhq/inth/packages/go/...
```

The directory contains [AGENTS.md](AGENTS.md), [SKILL.md](SKILL.md) and [executable examples](example_test.go). See the [Apache 2.0 license](LICENSE).
