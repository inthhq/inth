// The local demo injects its own transport, which is internal API. An app needs
// only `import InthApple` and `import InthCore`, as `installHosted` shows.
@_spi(InthInternal) import InthApple
@_spi(InthInternal) import InthCore
import Foundation

struct SampleConfiguration {
    let projectURL: URL?
    let privacyPolicyURL: URL
    let headless: Bool
    let demoUnavailable: Bool
    var isDemo: Bool { projectURL == nil }

    static func load() throws -> Self {
        let arguments = ProcessInfo.processInfo.arguments
        // UI tests opt into a separate Keychain service and never use a configured backend.
        let testing = arguments.contains("--ui-testing")
        let project = testing ? nil : (
            Bundle.main.object(forInfoDictionaryKey: "InthProjectURL") as? String
                ?? Bundle.main.object(forInfoDictionaryKey: "InthBackendURL") as? String
        )
        let privacy = Bundle.main.object(forInfoDictionaryKey: "InthPrivacyPolicyURL") as? String
        return try Self(
            project: project, privacy: privacy,
            headless: arguments.contains("--headless"),
            demoUnavailable: arguments.contains("--demo-unavailable")
        )
    }

    init(project: String?, privacy: String?, headless: Bool, demoUnavailable: Bool) throws {
        func configured(_ value: String?) -> String? {
            guard let value, !value.isEmpty, !value.hasPrefix("$(") else { return nil }
            return value
        }
        if let project = configured(project) {
            guard let url = try? InthProjectURL.normalize(project) else { throw ConfigurationError.invalidProject }
            guard let privacy = configured(privacy), let policyURL = URL(string: privacy),
                  policyURL.scheme == "https", policyURL.host != nil else { throw ConfigurationError.missingPrivacyPolicy }
            projectURL = url
            privacyPolicyURL = policyURL
        } else {
            projectURL = nil
            // Placeholder for this local demonstration, never presented as the app's policy.
            privacyPolicyURL = URL(string: "https://example.com/privacy")!
        }
        self.headless = headless
        self.demoUnavailable = demoUnavailable
    }

    func install() throws -> ConsentCore {
        if let projectURL { return try installHosted(projectURL: projectURL) }
        let testing = ProcessInfo.processInfo.arguments.contains("--ui-testing")
        let service = testing ? "com.inth.examples.swiftui.tests" : "com.inth.examples.swiftui.demo"
        let store = KeychainStore(service: service)
        if testing && ProcessInfo.processInfo.arguments.contains("--reset-demo") { store.removeAll() }
        return try InthApple.install(CoreConfig(
            store: store, consentCategories: [.necessary, .analytics],
            sessionTransport: DemoTransport(unavailable: demoUnavailable), property: "swiftui-consent-demo"
        ))
    }

    // #region docs:swiftui-hosted title="Sources/sample-configuration.swift"
    private func installHosted(projectURL: URL) throws -> ConsentCore {
        try InthApple.install(InthAppleConfiguration(
            projectURL: projectURL.absoluteString,
            storage: .keychain(service: "com.inth.examples.swiftui.hosted"),
            consentCategories: [.necessary, .analytics]
        ))
    }
    // #endregion docs:swiftui-hosted
}

enum ConfigurationError: LocalizedError {
    case invalidProject, missingPrivacyPolicy
    var errorDescription: String? {
        switch self {
        case .invalidProject: return "Set INTH_PROJECT_URL to the project URL from your Inth dashboard, such as https://your-project.inth.app."
        case .missingPrivacyPolicy: return "Set INTH_PRIVACY_POLICY_URL to your app's HTTPS privacy policy."
        }
    }
}
