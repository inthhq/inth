# React sandbox for contract 2

A React page that runs the contract-2 consent session end to end against a
mocked v2 backend. It shows the stock banner, preference centre and trigger
rendered from the session's envelope, a gated script, iframe and network
call, and a plain debug panel with the envelope, `has()`, the outbox, the
v4 record, GPC and the mock backend's own state.

It is a test app, not a starter: it reads internal packages
(`@inth/sdk-core/session`, `@inth/sdk-browser`) and the conformance
fixtures directly.

## Run it

From the repository root:

```sh
pnpm install
pnpm exec turbo run build --filter=@inth/fixture-react-v2-sandbox^...
pnpm --dir internals/fixtures/react-v2-sandbox dev
```

Open <http://127.0.0.1:5173/>. `pnpm dev` alone serves the mock backend; no
other service is needed. Rebuild the SDK packages (the second command) after
changing them.

## Files

- `src/consent.ts`: the session kernel over the mock, `createSessionSurfaces`
  mounted through `mountConsentUI`, and the script loader, iframe blocker and
  network blocker reading the kernel's gates.
- `mock/backend.ts`: `/init`, `/state`, `/commands`, `/manifest` and
  `/context` for each scenario. It answers with `createMockV2Transport` from
  `@inth/conformance/fixtures/v2-envelopes`, which applies each command with
  the policy-packs engine. `mock/plugin.ts` serves it from the Vite dev and
  preview servers under `/mock/<scenario>/v1/consent/*`.
- `src/debug-panel.tsx` and `src/demos.tsx`: the debug panel and the gated
  resources, in plain HTML.

## Scenarios

Pick one from the select at the top. Switching scenario, or **Start over as
a new visitor**, clears this browser's storage and resets that scenario's
mock backend: the mock holds one visitor per scenario. A plain reload keeps
both, so a choice shows up again after reload, and the debug panel's "Mock
backend" row shows the server's revision and grants.

| Scenario | What it shows |
| --- | --- |
| Opt-in region (DE) | ePrivacy consent. Every service stays blocked until accepted. Accept, reject or customise in the preference centre; the script (posthog), iframe (google-ads) and network call (crm) follow their service's gate. |
| Opt-out region with GPC (US-CA) | The page reports GPC, so the first `/commands` call records the signal and the Google Ads `share` gate closes with a `signal-active` reason. The notice banner shows "Your Privacy Choices", the notice at collection link and "Opt-Out Request Honored". |
| Manifest mode (GB) | The policy comes from `/manifest` and `/context` (see "last calls" in the debug panel); writes still go to `/commands`. Shows the persistent "Privacy settings" trigger and the posthog objection switch. |
| Offline, bundled manifest (DE) | No backend at all: the policy comes from a manifest bundled into the page. Choices apply locally and stay in the outbox as open, local-only acts. |
| Policy-pack update (DE) | Starts with a policy that lists only posthog. Accept it, then **Publish policy update and reload**: the new policy adds Google Ads and Acme CRM, the banner comes back for them, and the posthog grant is kept. |

`window.__sandbox` holds the session, kernel and client for poking at from
the devtools console, for example
`__sandbox.session.gate({ service: 'posthog' })`.

## Known gaps

- The React session components (`ConsentSessionProvider`, session hooks,
  `Control`) are not on `pp-web-ui` yet, so the page mounts the browser
  stock surfaces with `createSessionSurfaces`. A browser client in
  `testing()` mode hosts them; the session decides what they show.
- In US-CA, posthog has a `notice` requirement but the fixture's policy has
  no first-layer notice row, so its gate stays closed with
  `notice-undelivered` even after "Got it".
- A script the loader added stays on the page after its gate closes;
  reload to see it blocked.
