import Foundation

// MARK: - Policies Session Experiments (Port of packages/sdk/core/src/session/experiment.ts)

/// Validation error thrown when a policies-session experiment is malformed or attempts
/// to vary anything other than look (`theme` tokens and action styles).
public struct SessionExperimentError: Error, Equatable, Sendable, CustomStringConvertible {
    public let message: String

    public init(_ message: String) {
        self.message = message
    }

    public var description: String { message }
}

/// Wire `{ id, arm }` experiment reference attached to command batches and impressions.
@_spi(InthInternal) public struct SessionExperimentRef: Codable, Equatable, Hashable, Sendable {
    public let arm: String
    public let id: String

    public init(id: String, arm: String) {
        self.id = id
        self.arm = arm
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(arm, forKey: .arm)
        try c.encode(id, forKey: .id)
    }

    private enum CodingKeys: String, CodingKey {
        case arm, id
    }
}

/// Styling of one consent action inside an experiment arm's `theme.consentActions`.
public struct SessionExperimentActionStyle: Codable, Equatable, Hashable, Sendable {
    public var variant: String?
    public var mode: String?

    public init(variant: String? = nil, mode: String? = nil) {
        self.variant = variant
        self.mode = mode
    }
}

/// Theme overrides an experiment arm merges over the host theme.
///
/// Policies-session experiment arms vary look only (theme tokens and action styles).
/// Any unsupported theme field or action style key is refused during validation or decoding.
public struct SessionExperimentArmTheme: Equatable, Hashable, Sendable {
    public static let allowedThemeKeys: Set<String> = [
        "colors",
        "consentActions",
        "dark",
        "motion",
        "radius",
        "shadows",
        "slots",
        "spacing",
        "typography",
    ]

    public static let allowedActionKeys: Set<String> = [
        "accept",
        "customize",
        "default",
        "dismiss",
        "primary",
        "reject",
    ]

    public var colors: [String: Policy.Value]?
    public var dark: [String: Policy.Value]?
    public var typography: [String: Policy.Value]?
    public var spacing: [String: Policy.Value]?
    public var radius: [String: Policy.Value]?
    public var shadows: [String: Policy.Value]?
    public var motion: [String: Policy.Value]?
    public var consentActions: [String: SessionExperimentActionStyle]?
    public var slots: [String: Policy.Value]?

    public init(
        colors: [String: Policy.Value]? = nil,
        dark: [String: Policy.Value]? = nil,
        typography: [String: Policy.Value]? = nil,
        spacing: [String: Policy.Value]? = nil,
        radius: [String: Policy.Value]? = nil,
        shadows: [String: Policy.Value]? = nil,
        motion: [String: Policy.Value]? = nil,
        consentActions: [String: SessionExperimentActionStyle]? = nil,
        slots: [String: Policy.Value]? = nil
    ) {
        self.colors = colors
        self.dark = dark
        self.typography = typography
        self.spacing = spacing
        self.radius = radius
        self.shadows = shadows
        self.motion = motion
        self.consentActions = consentActions
        self.slots = slots
    }
}

extension SessionExperimentArmTheme: Codable {
    private struct AnyKey: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }

    private enum CodingKeys: String, CodingKey {
        case colors, consentActions, dark, motion, radius, shadows, slots, spacing, typography
    }

    public init(from decoder: any Decoder) throws {
        let raw = try decoder.container(keyedBy: AnyKey.self)
        let badKeys = raw.allKeys.map(\.stringValue).filter { !Self.allowedThemeKeys.contains($0) }.sorted()
        if !badKeys.isEmpty {
            throw DecodingError.dataCorrupted(DecodingError.Context(
                codingPath: decoder.codingPath,
                debugDescription: "Unsupported theme field(s): \(badKeys.joined(separator: ", ")). Policies-session experiment arms may vary theme tokens and action styles only."
            ))
        }
        let c = try decoder.container(keyedBy: CodingKeys.self)
        colors = try c.decodeIfPresent([String: Policy.Value].self, forKey: .colors)
        dark = try c.decodeIfPresent([String: Policy.Value].self, forKey: .dark)
        typography = try c.decodeIfPresent([String: Policy.Value].self, forKey: .typography)
        spacing = try c.decodeIfPresent([String: Policy.Value].self, forKey: .spacing)
        radius = try c.decodeIfPresent([String: Policy.Value].self, forKey: .radius)
        shadows = try c.decodeIfPresent([String: Policy.Value].self, forKey: .shadows)
        motion = try c.decodeIfPresent([String: Policy.Value].self, forKey: .motion)
        consentActions = try c.decodeIfPresent([String: SessionExperimentActionStyle].self, forKey: .consentActions)
        slots = try c.decodeIfPresent([String: Policy.Value].self, forKey: .slots)
        if let actions = consentActions {
            let badActions = actions.keys.filter { !Self.allowedActionKeys.contains($0) }.sorted()
            if !badActions.isEmpty {
                throw DecodingError.dataCorruptedError(
                    forKey: .consentActions,
                    in: c,
                    debugDescription: "Unsupported action style(s): \(badActions.joined(separator: ", "))."
                )
            }
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(colors, forKey: .colors)
        try c.encodeIfPresent(consentActions, forKey: .consentActions)
        try c.encodeIfPresent(dark, forKey: .dark)
        try c.encodeIfPresent(motion, forKey: .motion)
        try c.encodeIfPresent(radius, forKey: .radius)
        try c.encodeIfPresent(shadows, forKey: .shadows)
        try c.encodeIfPresent(slots, forKey: .slots)
        try c.encodeIfPresent(spacing, forKey: .spacing)
        try c.encodeIfPresent(typography, forKey: .typography)
    }
}

/// One arm of a policies-session experiment.
///
/// An arm may change look only (`theme`); layout, actions, preferences, opt-out links,
/// and wording are fixed by the resolved policy.
public struct SessionExperimentArm: Equatable, Hashable, Sendable {
    public var theme: SessionExperimentArmTheme?

    public init(theme: SessionExperimentArmTheme? = nil) {
        self.theme = theme
    }
}

extension SessionExperimentArm: Codable {
    private struct AnyKey: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }

    private enum CodingKeys: String, CodingKey {
        case theme
    }

    public init(from decoder: any Decoder) throws {
        let raw = try decoder.container(keyedBy: AnyKey.self)
        let disallowed = raw.allKeys.map(\.stringValue).filter { $0 != "theme" }.sorted()
        if !disallowed.isEmpty {
            throw DecodingError.dataCorrupted(DecodingError.Context(
                codingPath: decoder.codingPath,
                debugDescription: "Unsupported experiment arm field(s): \(disallowed.joined(separator: ", ")). Policies-session experiment arms may vary `theme` only."
            ))
        }
        let c = try decoder.container(keyedBy: CodingKeys.self)
        theme = try c.decodeIfPresent(SessionExperimentArmTheme.self, forKey: .theme)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(theme, forKey: .theme)
    }
}

/// An A/B experiment on consent UI look (`theme`).
///
/// `"control"` is always the host's base theme and must not be listed in ``arms``.
/// Pass ``arm`` when an external flag provider assigns the arm, or omit ``arm`` and
/// optionally provide ``split`` weights so Inth assigns and persists an arm across launches.
public struct SessionExperiment: Equatable, Sendable {
    public static let controlArm = "control"
    public static let maxChars = SessionWire.experimentMaxChars

    public let id: String
    public let arms: [String: SessionExperimentArm]
    /// Deterministic order of arm names for weighted random assignment.
    public let armOrder: [String]
    /// Host-assigned arm (`"control"` or a key of ``arms``), or `nil` for Inth assignment.
    public let arm: String?
    /// Relative split weights keyed by `"control"` or arm names; `nil` means equal weights.
    public let split: [String: Double]?
    public let acknowledgeDiagnostics: Bool

    public init(
        id: String,
        arms: [String: SessionExperimentArm],
        arm: String? = nil,
        split: [String: Double]? = nil,
        acknowledgeDiagnostics: Bool = false,
        armOrder: [String]? = nil
    ) {
        self.id = id
        self.arms = arms
        self.armOrder = armOrder ?? arms.keys.sorted(by: PolicyDigest.compareUTF16)
        self.arm = arm
        self.split = split
        self.acknowledgeDiagnostics = acknowledgeDiagnostics
    }

    /// All arm names with `"control"` first followed by declared arms in deterministic order.
    public var armNames: [String] {
        [Self.controlArm] + armOrder.filter { $0 != Self.controlArm }
    }

    /// Whether `name` is `"control"` or a declared key of ``arms``.
    public func isArm(_ name: String) -> Bool {
        name == Self.controlArm || arms[name] != nil
    }

    /// Validates experiment id, arm names, host arm, split weights, and look-only theme rules.
    /// - Throws: ``SessionExperimentError`` naming the experiment, arm, and invalid field.
    public func validate() throws {
        if id.isEmpty || id.utf16.count > Self.maxChars {
            throw SessionExperimentError(
                "inth experiment \"\(id)\": `id` must be 1..\(Self.maxChars) characters."
            )
        }
        let label = "inth experiment \"\(id)\""
        if Self.hasControlOrLoneSurrogate(id) {
            throw SessionExperimentError(
                "\(label): `id` must not contain control characters or unpaired surrogates."
            )
        }
        if arms[Self.controlArm] != nil {
            throw SessionExperimentError(
                "\(label): `control` is your base theme; do not list it in `arms`."
            )
        }
        if let arm, !isArm(arm) {
            throw SessionExperimentError(
                "\(label): arm \"\(arm)\" is not `control` or one of `arms`."
            )
        }
        if arm == nil, let split {
            let unknown = split.keys.filter { !isArm($0) }.sorted(by: PolicyDigest.compareUTF16)
            if !unknown.isEmpty {
                let listed = unknown.map { "\"\($0)\"" }.joined(separator: ", ")
                let verb = unknown.count == 1 ? "is not an arm" : "are not arms"
                throw SessionExperimentError("\(label): split names \(listed), which \(verb).")
            }
            let total = split.values.reduce(0.0) { sum, weight in
                sum + max(0.0, weight)
            }
            if !(total > 0) || !total.isFinite {
                throw SessionExperimentError(
                    "\(label): split must give at least one arm a finite positive weight."
                )
            }
        }
        for (armName, armValue) in arms.sorted(by: { PolicyDigest.compareUTF16($0.key, $1.key) }) {
            if armName.isEmpty || armName.utf16.count > Self.maxChars {
                throw SessionExperimentError(
                    "\(label): arm name \"\(armName)\" must be 1..\(Self.maxChars) characters."
                )
            }
            if Self.hasControlOrLoneSurrogate(armName) {
                throw SessionExperimentError(
                    "\(label): arm name \"\(armName)\" must not contain control characters or unpaired surrogates."
                )
            }
            if let actions = armValue.theme?.consentActions {
                let badActions = actions.keys
                    .filter { !SessionExperimentArmTheme.allowedActionKeys.contains($0) }
                    .sorted(by: PolicyDigest.compareUTF16)
                if !badActions.isEmpty {
                    let listed = badActions.map { "`theme.consentActions.\($0)`" }.joined(separator: ", ")
                    throw SessionExperimentError(
                        "\(label) arm \"\(armName)\": unsupported action style \(listed)."
                    )
                }
            }
        }
    }

    static func hasControlOrLoneSurrogate(_ value: String) -> Bool {
        for scalar in value.unicodeScalars {
            let v = scalar.value
            if v <= 0x1F || (v >= 0x7F && v <= 0x9F) {
                return true
            }
        }
        return false
    }
}

/// The assigned experiment arm running on a session.
public struct SessionExperimentAssignment: Codable, Equatable, Hashable, Sendable {
    public enum AssignedBy: String, Codable, Equatable, Hashable, Sendable {
        case host
        case inth
    }

    public let id: String
    public let arm: String
    public let assignedBy: AssignedBy
    public let acknowledgedDiagnostics: Bool

    public init(
        id: String,
        arm: String,
        assignedBy: AssignedBy,
        acknowledgedDiagnostics: Bool = false
    ) {
        self.id = id
        self.arm = arm
        self.assignedBy = assignedBy
        self.acknowledgedDiagnostics = acknowledgedDiagnostics
    }
}

// MARK: - POST /v1/consent/impressions (Schema 3)

/// What the visitor was shown when an experiment's first layer appeared.
@_spi(InthInternal) public struct SessionImpressionShown: Codable, Equatable, Hashable, Sendable {
    public let age: String
    public let artifact: String
    public let language: String
    public let policy: String
    public let territory: String?

    public init(age: String, artifact: String, language: String, policy: String, territory: String?) {
        self.age = age
        self.artifact = artifact
        self.language = language
        self.policy = policy
        self.territory = territory
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(age, forKey: .age)
        try c.encode(artifact, forKey: .artifact)
        try c.encode(language, forKey: .language)
        try c.encode(policy, forKey: .policy)
        try c.encode(territory, forKey: .territory)
    }

    private enum CodingKeys: String, CodingKey {
        case age, artifact, language, policy, territory
    }
}

/// Request body of `POST /v1/consent/impressions` for first-layer experiment reporting.
@_spi(InthInternal) public struct SessionImpressionRequest: Codable, Equatable, Hashable, Sendable {
    public let experiment: SessionExperimentRef
    public let property: String?
    public let sdk: String?
    public let shown: SessionImpressionShown
    public let subjectId: String

    public init(
        subjectId: String,
        property: String?,
        experiment: SessionExperimentRef,
        shown: SessionImpressionShown,
        sdk: String? = nil
    ) {
        self.subjectId = subjectId
        self.property = property
        self.experiment = experiment
        self.shown = shown
        self.sdk = sdk
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(experiment, forKey: .experiment)
        try c.encode(property, forKey: .property)
        try c.encodeIfPresent(sdk, forKey: .sdk)
        try c.encode(shown, forKey: .shown)
        try c.encode(subjectId, forKey: .subjectId)
    }

    private enum CodingKeys: String, CodingKey {
        case experiment, property, sdk, shown, subjectId
    }
}

// MARK: - Assignment & Persistence Engine

enum SessionExperimentEngine {
    static let warnedImpressionStatuses: Set<Int> = [400, 404, 413]

    private struct StoredArm: Codable {
        let id: String
        let arm: String
    }

    static func assign(
        _ experiment: SessionExperiment,
        store: (any ConsentStore)?,
        storageKey: String,
        random: () -> Double
    ) -> SessionExperimentAssignment {
        if let hostArm = experiment.arm {
            return SessionExperimentAssignment(
                id: experiment.id,
                arm: hostArm,
                assignedBy: .host,
                acknowledgedDiagnostics: experiment.acknowledgeDiagnostics
            )
        }
        if let store,
           let data = store.data(for: storageKey),
           let stored = try? JSONDecoder().decode(StoredArm.self, from: data),
           stored.id == experiment.id,
           experiment.isArm(stored.arm)
        {
            return SessionExperimentAssignment(
                id: experiment.id,
                arm: stored.arm,
                assignedBy: .inth,
                acknowledgedDiagnostics: experiment.acknowledgeDiagnostics
            )
        }
        let names = experiment.armNames
        let weights: [Double] = names.map { name in
            if let split = experiment.split {
                return max(0.0, split[name] ?? 0.0)
            }
            return 1.0
        }
        let total = weights.reduce(0.0, +)
        var point = random() * total
        for (index, name) in names.enumerated() {
            point -= weights[index]
            if point < 0 {
                return SessionExperimentAssignment(
                    id: experiment.id,
                    arm: name,
                    assignedBy: .inth,
                    acknowledgedDiagnostics: experiment.acknowledgeDiagnostics
                )
            }
        }
        return SessionExperimentAssignment(
            id: experiment.id,
            arm: names.last ?? SessionExperiment.controlArm,
            assignedBy: .inth,
            acknowledgedDiagnostics: experiment.acknowledgeDiagnostics
        )
    }

    static func persist(
        _ assignment: SessionExperimentAssignment,
        store: (any ConsentStore)?,
        storageKey: String
    ) {
        guard assignment.assignedBy == .inth, let store else { return }
        let record = StoredArm(id: assignment.id, arm: assignment.arm)
        guard let data = try? JSONEncoder().encode(record) else { return }
        _ = store.set(data, for: storageKey)
    }

    static func themeFor(
        _ experiment: SessionExperiment?,
        assignment: SessionExperimentAssignment?
    ) -> SessionExperimentArmTheme? {
        guard let experiment,
              let assignment,
              assignment.id == experiment.id,
              assignment.arm != SessionExperiment.controlArm
        else {
            return nil
        }
        return experiment.arms[assignment.arm]?.theme
    }
}
