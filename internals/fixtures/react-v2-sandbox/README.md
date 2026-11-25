# React sandbox for contract 2

A React page that runs the contract-2 consent session end to end against a
mocked v2 backend. It shows the stock React Privacy Choices banner, dialog,
link and trigger rendered from the session's envelope through
`ConsentSessionProvider`, a gated script, iframe and network call, and a
plain debug panel with the envelope, `has()`, the outbox, the v4 record,
GPC and the mock backend's own state.

It is a test app, not a starter: it reads internal entry points
(`@inth/sdk/session`, `@inth/sdk/runtime`) and the conformance fixtures
directly.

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

- `src/consent.ts`: `createConsentRuntime` with a `contract` that runs
  `createSessionKernel` over the mock (`policyPacks()` with the scenario's
  transport and GPC), and the runtime's own script loader, iframe blocker
  and network blocker reading the kernel's gates.
- `src/app.tsx`: `InthProvider` over that runtime, and
  `ConsentSessionProvider` over its session with the stock
  `ConsentBanner` (a Card, Banner or Drawer from the envelope's
  container; Customize opens the choices in place), the Privacy Choices
  `ConsentDialog` (the rights first, then the envelope's rows),
  `ConsentDialogTrigger` and a footer `PrivacyChoicesLink` named from the
  session's rights. The "Open preference centre" button calls the session
  surface's `openSettings`.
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
| Opt-in region (DE) | ePrivacy consent. Every service stays blocked until accepted. Accept, reject or customise in the banner or the preference centre; the script (posthog), iframe (google-ads) and network call (crm) follow their service's gate. |
| Opt-out region with GPC (US-CA) | The page reports GPC, so the first `/commands` call records the signal and the google-ads gate closes with a `signal-active` reason for its `share` activity. posthog loads. The notice banner shows "Your Privacy Choices", the notice at collection link and "Opt-Out Request Honored". crm is not in this policy, so its call stays blocked. |
| Manifest mode (GB) | The view comes from `/manifest` alone (the transport is given the territory, as a server render would); a write asks `/context` first and then goes to `/commands` (see "last calls" in the debug panel). Shows the persistent "Privacy settings" link and the posthog objection switch. crm is not in this policy. |
| Offline, bundled manifest (DE) | No backend at all: the policy comes from a manifest bundled into the page. Choices apply locally and stay in the outbox as open, local-only acts. |
| Policy-pack update (DE) | Starts with a policy that lists only posthog. Accept it, then **Publish policy update and reload**: the new policy adds Google Ads and Acme CRM, the banner comes back for them, and the posthog grant is kept. |

`window.__sandbox` holds the runtime, kernel and session for poking at from
the devtools console, for example
`__sandbox.session.gate({ service: 'posthog' })`.

## Known gaps

- Saving the preference centre records only the switches the person
  changed. In DE, customising measurement alone leaves marketing
  unanswered, so the banner comes back on the next page load.
- Accept all grants each service but not its purpose, so `has('measurement')`
  stays false and the preference centre shows the purpose rows off while
  their services are on.
- A script the loader added stays on the page after its gate closes;
  reload to see it blocked.
- A choice followed at once by a reload is sometimes lost (hosted and
  offline alike): the banner comes back. Waiting a moment before reloading
  keeps it.
