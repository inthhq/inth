# Server protocol cases

`cases.json` version 1 contains synthetic requests, service responses and expected results. Each runner supplies its own fake project URL and bearer key.

- `input` is the application's argument to `checkConsent`, `createIdentityToken` or `identify`. For checks with no property, select all properties explicitly.
- Compare `request` by HTTP method, individually decoded path segments, decoded query pairs and parsed JSON body. A slash in a subject ID must stay inside a single segment.
- Return `response.status` and `response.body` from a local server or injected transport.
- On success, compare the normalized result with `expected.data`. Timestamps in the sync snapshot and opt-outs are epoch milliseconds. Token expiry is RFC 3339. Older snapshots can omit `optIn`. Ignore unknown fields, including the link's extra `optOut`.
- On failure, compare `expected.error.code`, optional `apiCode` and `requestId`, and the HTTP status. Never use grants from a malformed success.

Run the Node cases and OpenAPI compatibility check with `pnpm --filter @inth/node test`. The default spec is the checked-in filtered v1 export. To check a candidate before updating that copy, set `INTH_V1_OPENAPI` to its absolute file path.

Run the Go cases from `packages/go` with `go test ../server-protocol/contract_test.go`. The same test runs from an independent consumer by passing the absolute path to the test file. The module has no runtime dependency on these fixtures.
