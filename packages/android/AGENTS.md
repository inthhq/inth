# Inth for Android: notes for coding agents

This file ships in the sources jar of `com.inth:inth-core`, `com.inth:inth-android`
and `com.inth:inth-consent-ui`, and is the overview page of their API docs. It
tells an agent working in an app that uses these artifacts where the guides are
and which rules the integration must keep.

## Where the docs are

Complete, version-matched Markdown guides ship inside each artifact's `-sources.jar`
beside this file:

- Start with `./docs/frameworks/android/quickstart.md` (and `./docs/README.md` for
  the full index of Android and mobile integration guides).
- Read `./SKILL.md` for Android integration rules and topic links.
- Online docs are at `https://inth.com/docs/sdk/android` (quickstart,
  configuration, headless, customize, IAB, GPP, offline consent, identity,
  WebViews, verification, and troubleshooting).
- Source pages live in `packages/sdk/docs/frameworks/android/` (built with shared
  mobile sections in `packages/sdk/docs/shared/mobile/`).
- `packages/android/README.md` beside this file lists the Maven artifacts.

## Rules the integration keeps

- Install one engine, once, in `Application.onCreate`, with
  `InthAndroid.install(context, NativeConfig(projectUrl = ...))`, or use
  manifest startup with `com.inth.PROJECT_URL` (legacy `com.inth.BACKEND_URL`
  is still accepted). Read it later through `Inth.current`. Never install a
  second engine.
- `projectUrl` is the project URL from the Inth dashboard, such as
  `https://your-project.inth.app`. No other host is accepted, and there is no
  custom transport or offline mode.
- Use `NativeConfig(dryRun = true)` only in debug builds and CI. It drops consent
  records, and a release build refuses to start with it.
- A release build refuses a temporary sandbox project URL
  (`sandbox-…-inth-sandbox.inth.app`). Claim the project with `npx inth login` and
  use the URL it prints. Set `allowUnclaimedSandbox = true` only for a preview build.
- `snapshot`, `isAllowed`, `decision` and `isReady` read cached state and never
  block, so SDK initializers may call them on the main thread.
- Start an optional SDK only on `ConsentDecision.GRANTED`, and keep a `gate` or
  `gateDecision` subscription so a withdrawal stops it. `PENDING` is not a
  refusal: keep listening. Disable the vendor's own auto-initialization first.
- Keep a Privacy settings action reachable after the first prompt closes.
- Under a US state opt-out policy, also show `PrivacyChoicesLink` from
  `inth-consent-ui` as a row in the app's settings list, not in a bar over the
  app, with `InthConsent` on screen to draw its confirmation. Opting
  back in takes two steps; call `ConsentDraft.optIn()` only after the person confirms.
- `CommitResult.ok` means the choice is stored on the device and queued for
  delivery. It does not mean the backend has it. Under `dryRun` the choice is
  stored and nothing is queued, so `queued` is false.
- Consent and Android platform permissions are separate. Neither grants the
  other.
