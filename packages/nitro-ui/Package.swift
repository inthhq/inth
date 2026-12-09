// swift-tools-version: 6.2

import Foundation
import PackageDescription

// InthNitroUI is the NitroUI binding for the Inth native consent cores on iOS.
//
// Two build contexts share this manifest:
//
// 1. Inside a NitroUI app (`nitro-ui prepare` links this package into
//    `.nitro/native/app-inthnitroui` beside `../nitro-core` and runs Nitrogen to
//    populate `nitrogen/generated/`). The manifest exports the `InthNitroUI` library
//    product (`InthNitroUICxx`, `InthNitroUI`, `InthNitroUISwiftBridge`) linking
//    against `NitroModules` plus the vendored `InthCore`, `InthApple`, and
//    `InthConsentUI` targets.
// 2. Standalone (`swift test --package-path packages/nitro-ui` in this repository).
//    Neither `../nitro-core` nor `nitrogen/generated` exists here, so only the
//    Nitro-free targets (`InthCore`, `InthApple`, `InthConsentUI`,
//    `InthNitroUIBridge`) and `InthNitroUITests` are built.

let moduleName = "InthNitroUI"
let generated = "nitrogen/generated"

let packageRoot = URL(fileURLWithPath: Context.packageDirectory)
let hasNitroCore = FileManager.default.fileExists(
    atPath: packageRoot.appendingPathComponent("../nitro-core/Package.swift").standardizedFileURL.path
)
let hasNitrogenGenerated = FileManager.default.fileExists(
    atPath: packageRoot.appendingPathComponent("\(generated)/apple/\(moduleName)Autolinking.cpp").path
)
let buildNitroModule = hasNitroCore && hasNitrogenGenerated

let cxxSettings: [CXXSetting] = [
    .define("DEBUG", .when(configuration: .debug)),
    .define("NDEBUG", .when(configuration: .release)),
    .disableWarning("nullability-extension"),
]

var packageDependencies: [Package.Dependency] = []
var products: [Product] = [
    .library(name: "InthNitroUIBridge", targets: ["InthNitroUIBridge"]),
]

var targets: [Target] = [
    .target(
        name: "InthCore",
        path: "vendor/InthCore",
        resources: [.copy("Resources/PrivacyInfo.xcprivacy")],
        swiftSettings: [.swiftLanguageMode(.v5)]
    ),
    .target(
        name: "InthApple",
        dependencies: ["InthCore"],
        path: "vendor/InthApple",
        swiftSettings: [.swiftLanguageMode(.v5)]
    ),
    .target(
        name: "InthConsentUI",
        dependencies: ["InthCore", "InthApple"],
        path: "vendor/InthConsentUI",
        swiftSettings: [.swiftLanguageMode(.v5)]
    ),
    .target(
        name: "InthNitroUIBridge",
        dependencies: ["InthCore", "InthApple"],
        path: "ios",
        exclude: ["Nitro", "Tests"].filter { exists("ios/\($0)") },
        sources: ["Bridge"],
        resources: [.copy("Resources/Privacy.xcprivacy")],
        swiftSettings: [.swiftLanguageMode(.v5)]
    ),
]

if buildNitroModule {
    packageDependencies.append(.package(path: "../nitro-core"))

    let nitroDependencies: [Target.Dependency] = [
        .product(name: "NitroModules", package: "nitro-core"),
    ]
    let swiftSources = ["ios/Nitro", "\(generated)/apple/swift"]
    let bridgeSources = ["c++", "\(moduleName)-Swift-Cxx-Bridge.cpp", "\(moduleName)Autolinking.cpp"]
    let cxxSources = ["\(generated)/shared/c++"]

    products.insert(
        .library(
            name: moduleName,
            targets: ["\(moduleName)Cxx", moduleName, "\(moduleName)SwiftBridge"]
        ),
        at: 0
    )

    let nitroCxxTarget: Target = .target(
        name: "\(moduleName)Cxx",
        dependencies: nitroDependencies,
        path: ".",
        exclude: excludes(in: ".", keeping: cxxSources),
        sources: cxxSources,
        publicHeadersPath: "\(generated)/shared/c++/include",
        cxxSettings: cxxSettings
    )
    let nitroAppleCxxTarget: Target = .target(
        name: "\(moduleName)AppleCxx",
        dependencies: [.target(name: "\(moduleName)Cxx")] + nitroDependencies,
        path: "\(generated)/apple/\(moduleName)AppleCxx",
        cxxSettings: cxxSettings
    )
    let nitroSwiftDeps: [Target.Dependency] = [
        .target(name: "\(moduleName)AppleCxx"),
        .target(name: "InthNitroUIBridge"),
        .target(name: "InthCore"),
        .target(name: "InthApple"),
        .target(name: "InthConsentUI"),
    ] + nitroDependencies
    let nitroSwiftSettings: [SwiftSetting] = [
        .swiftLanguageMode(.v5),
        .unsafeFlags(["-strict-concurrency=minimal"]),
        .enableUpcomingFeature("InternalImportsByDefault"),
        .enableUpcomingFeature("MemberImportVisibility"),
        .interoperabilityMode(.Cxx),
        .unsafeFlags(["-Xfrontend", "-clang-header-expose-decls=has-expose-attr-or-stdlib"]),
        .unsafeFlags([
            "-Xfrontend", "-clang-header-expose-module",
            "-Xfrontend", "NitroModules=NitroModules-Swift.h",
        ]),
    ]
    let nitroSwiftTarget: Target = .target(
        name: moduleName,
        dependencies: nitroSwiftDeps,
        path: ".",
        exclude: excludes(in: ".", keeping: swiftSources),
        sources: swiftSources,
        cxxSettings: cxxSettings,
        swiftSettings: nitroSwiftSettings
    )
    let nitroSwiftBridgeCxxSettings: [CXXSetting] = cxxSettings + [
        .unsafeFlags(["-I${GENERATED_MODULEMAP_DIR}", "-fno-modules"]),
    ]
    let nitroSwiftBridgeTarget: Target = .target(
        name: "\(moduleName)SwiftBridge",
        dependencies: [.target(name: moduleName), .target(name: "\(moduleName)AppleCxx")] + nitroDependencies,
        path: "\(generated)/apple",
        exclude: excludes(in: "\(generated)/apple", keeping: bridgeSources) + ["c++/include"],
        sources: bridgeSources,
        publicHeadersPath: "c++/include",
        cxxSettings: nitroSwiftBridgeCxxSettings
    )

    targets.append(nitroCxxTarget)
    targets.append(nitroAppleCxxTarget)
    targets.append(nitroSwiftTarget)
    targets.append(nitroSwiftBridgeTarget)
} else {
    targets.append(
        .testTarget(
            name: "InthNitroUITests",
            dependencies: ["InthNitroUIBridge", "InthCore", "InthApple", "InthConsentUI"],
            path: "ios/Tests/InthNitroUITests",
            swiftSettings: [.swiftLanguageMode(.v5)]
        )
    )
}

let package = Package(
    name: moduleName,
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: products,
    dependencies: packageDependencies,
    targets: targets,
    cxxLanguageStandard: .cxx20
)

func exists(_ path: String) -> Bool {
    FileManager.default.fileExists(
        atPath: URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(path).path
    )
}

func excludes(in path: String, keeping sources: [String]) -> [String] {
    var parents: Set<String> = [""]
    for source in sources {
        var components = source.split(separator: "/").dropLast()
        while !components.isEmpty {
            parents.insert(components.joined(separator: "/"))
            components = components.dropLast()
        }
    }
    let root = URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(path)
    return parents.sorted().flatMap { parent in
        let entries =
            (try? FileManager.default.contentsOfDirectory(
                atPath: root.appendingPathComponent(parent).path
            )) ?? []
        return entries.sorted().compactMap { entry in
            let entryPath = parent.isEmpty ? entry : "\(parent)/\(entry)"
            return entry.hasPrefix(".") || sources.contains(entryPath) || parents.contains(entryPath)
                ? nil : entryPath
        }
    }
}
