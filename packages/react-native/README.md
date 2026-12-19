<p align="center">
  <a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Freact-native">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-dark.png">
      <img src="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-light.png" alt="Inth: the privacy platform for websites and apps">
    </picture>
  </a>
</p>

# @inth/react-native: native consent for mobile

<p>
<a href="https://github.com/inthhq/inth"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=light" alt="Stars"></picture></a>
<a href="https://github.com/inthhq/inth/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=light" alt="License"></picture></a>
<a href="https://inth.com/discord"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=light" alt="Discord"></picture></a>
<a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Freact-native"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=dark"><img src="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=light" alt="Made by Inth"></picture></a>
</p>

Native consent screens, saved privacy choices and SDK gates for React Native and Expo. SwiftUI renders iOS consent screens and Compose renders Android screens. Optional native SDKs can read permission before JavaScript starts.

## Key features

- Native consent prompts and a preference center that can be reopened from app settings
- Hooks and category commands for app-owned React Native controls
- Consent gates that stay current after grants and withdrawals
- Protected saved choices and queued delivery when the app is offline
- Native IAB purpose and partner choices, Additional Consent and separate ATT handling

## Prerequisites

- React Native 0.83.x through 0.88.x with the New Architecture enabled
- React >=19.2.0 <19.4.0, using the version prescribed by your React Native or Expo release
- iOS 16.4 or newer and Android `minSdk` 24. Android needs JDK 17 and `compileSdk` 36, or 37 for RN 0.87, RN 0.88 and Expo 58
- Expo SDK 55 through 58 requires a custom native build. Expo Go cannot load this package's native module
- The project URL from your Inth dashboard, such as https://your-project.inth.app. The mobile SDK works only with Inth hosted projects

## Installation

Install `@inth/react-native` from npm (`npx expo install @inth/react-native` in Expo, or `npm install @inth/react-native` in bare React Native). Android dependencies resolve from Maven Central automatically. Follow the [React Native quickstart](https://inth.com/docs/sdk/react-native/quickstart) or [Expo setup](https://inth.com/docs/sdk/react-native/expo). [Mobile availability](https://inth.com/docs/sdk/react-native/availability) records package coordinates and release scope.

## Documentation

See the [documentation](https://inth.com/docs/sdk/react-native/quickstart) for guides, API reference, and examples.

## Compatibility and updates

For a new app, target RN 0.88 with React 19.3, or Expo 58, and verify native builds and consent journeys before shipping. Older matrix versions remain compatibility targets for existing apps; Inth compatibility does not extend upstream maintenance. The Expo plugin raises the iOS deployment target to at least 16.4 and preserves higher targets. Compatibility checks cover packed types, maintained source types, Codegen and Expo prebuild; they do not establish native runtime acceptance for every version. We review each stable RN and Expo release, announce removals, and raise compatibility floors in an Inth major release. See [compatibility and updates](https://inth.com/docs/sdk/react-native/platform-support).

## Native setup before JavaScript

Start with an Inth project and its authored policy. The reference apps use https://example-inth.inth.app/. Replace it with your own project URL. Configure the native launch hooks before optional SDK startup; `InthProvider` attaches to that engine, checks the protocol and presents the native consent prompt when one is owed. Pass `privacyPolicyUrl`, or `autoPresent={false}` to present it yourself. It does not bootstrap a JavaScript consent engine. Disable vendor automatic startup and keep gates current after withdrawal.

## Local success and delivery

Check `CommitResult.ok` after each `useSaveConsents()` call. A resolved promise can refuse a commit. `ok: true, queued: true` means durable local success; it does not prove backend delivery. Keep refused drafts and retry controls. Stock native presenter outcomes report durable commits separately from presentation and dismissal.

## Guides

Start with the guide for your app. The package also includes version-matched Markdown under `docs/` for offline reading.

- [React Native quickstart](https://inth.com/docs/sdk/react-native/quickstart)
- [Expo and EAS](https://inth.com/docs/sdk/react-native/expo)
- [Bare React Native](https://inth.com/docs/sdk/react-native/bare)
- [Build your own UI](https://inth.com/docs/sdk/react-native/headless)
- [Customize native screens](https://inth.com/docs/sdk/react-native/customize)
- [Commands and outcomes](https://inth.com/docs/sdk/react-native/usage)
- [Native SDK gates](https://inth.com/docs/sdk/react-native/native-behaviour)
- [SwiftUI quickstart and UIKit](https://inth.com/docs/sdk/swift/quickstart)
- [Kotlin Android quickstart](https://inth.com/docs/sdk/android/quickstart)
- [Mobile SDK integrations](https://inth.com/docs/sdk/integrations/overview#mobile-sdks)
- [Offline consent](https://inth.com/docs/sdk/react-native/offline)
- [IAB and advertising](https://inth.com/docs/sdk/react-native/iab)
- [Verify mobile consent](https://inth.com/docs/sdk/react-native/verify)

## IAB and ads

Native IAB and Additional Consent APIs do not establish IAB registration, Google certification or AdMob interoperability. Vendor scope alone is not approved CMP configuration: set the Expo plugin's `iab` option, or the matching native metadata in bare RN, with your registered CMP ID, CMP version and publisher country code. There is no default CMP ID. ATT is a separate platform permission and never grants consent. Keep an ad integration disabled until its actual SDK, policy and certification requirements are verified.

## Inth hosted only, with dryRun for development

The mobile SDK works only with Inth hosted projects. Set `projectUrl` to the project URL from your Inth dashboard; prebuild and native startup refuse any other host. There is no `mode`, `initURL`, self-hosted backend, custom transport, or embedded policy. The SDK caches the last fetched policy on the device for subsequent offline launches, and queued records deliver after reconnecting. `dryRun: true` is for development and CI: consent works on the device and no consent record is sent. A release build refuses to start Inth with it. Set `autoBootstrap: false` when your native app installs the engine itself. The React components and headless hooks work the same either way. Browser script-loader and CSS APIs are not native SDK gates. See [configuration](https://inth.com/docs/sdk/react-native/configuration).

## First release scope

The first release includes native presenters, RN hooks and category commands, app-owned native installation, IAB CMP settings through the Expo plugin or native metadata, and standalone Swift/Kotlin APIs. A separate UI-free RN package is deferred. See [mobile availability](https://inth.com/docs/sdk/react-native/availability) for the supported integration paths.

## Docs for AI agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/react-native/AGENTS.md`. It indexes every guide in `node_modules/@inth/react-native/docs/`.

On the web, every page of the [Inth docs](https://inth.com/docs) has a Markdown version, and [llms.txt](https://inth.com/docs/llms.txt) lists them all.

## Support

- Join our [Discord community](https://inth.com/discord)
- Open an issue on our [GitHub repository](https://github.com/inthhq/inth/issues)
- Visit [inth.com](https://inth.com) and use the chat widget
- Contact our support team via email [support@inth.com](mailto:support@inth.com)

## Contributing

- Read the [contribution guidelines](https://github.com/inthhq/inth/blob/main/.github/CONTRIBUTING.md) before you open a pull request
- Open an issue or pull request on [GitHub](https://github.com/inthhq/inth)

## Security

Do not open a public issue for a security vulnerability. Report it privately through [GitHub's vulnerability reporting](https://github.com/inthhq/inth/security/advisories/new). We examine every valid report.

- Do not share the vulnerability in public forums, issues, or pull requests
- Give the steps to reproduce it and the versions it affects
- Give us time to release a fix before you disclose it

## License

[Apache License 2.0](https://github.com/inthhq/inth/blob/main/LICENSE)

---

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Freact-native)**
