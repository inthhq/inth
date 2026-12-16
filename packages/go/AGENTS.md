# Integrate the installed Inth Go module

Keep the version selected in the service's `go.mod`. Run these commands in
that module and read [the worker](examples/worker/main.go) and
[session handler](examples/worker/session.go) from the directory Go prints.

```sh
go list -m -f '{{.Version}} {{.Dir}}' github.com/inthhq/inth/packages/go
go doc github.com/inthhq/inth/packages/go
go run github.com/inthhq/inth/packages/go/examples/worker
```

The import is `github.com/inthhq/inth/packages/go`, package `inth`.
[SKILL.md](SKILL.md) covers both sign-in paths. Use the application's
verified account, the job's original property and the request or job context.
Reuse one client. Never ask for keys in chat or log identity proof.
If the service has no trusted device ID and no app to consume a token,
skip linking and preserve the sign-in response.

Check `err` before any decision. Only an explicit `inth.Granted` permits
opt-in analytics. Check again on every delivery attempt. Test the actual
outbound call count after withdrawal, refusal, expiry, malformed replies
and timeouts. Run the service's Go tests and report what you verified.
