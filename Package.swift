// swift-tools-version:5.9
import Foundation
import PackageDescription

let manifestDir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()

var targets: [Target] = [
    .target(
        name: "InthCore",
        path: "packages/swift/Sources/InthCore",
        resources: [.copy("Resources/PrivacyInfo.xcprivacy")]
    ),
    .target(
        name: "InthApple",
        dependencies: ["InthCore"],
        path: "packages/swift/Sources/InthApple"
    ),
    .target(
        name: "InthConsentUI",
        dependencies: ["InthCore", "InthApple"],
        path: "packages/swift/Sources/InthConsentUI"
    ),
]

if FileManager.default.fileExists(atPath: manifestDir.appendingPathComponent("packages/swift/Tests/InthCoreTests").path) {
    targets.append(
        .testTarget(
            name: "InthCoreTests",
            dependencies: ["InthCore"],
            path: "packages/swift/Tests/InthCoreTests"
        )
    )
}
if FileManager.default.fileExists(atPath: manifestDir.appendingPathComponent("packages/swift/Tests/InthAppleTests").path) {
    targets.append(
        .testTarget(
            name: "InthAppleTests",
            dependencies: ["InthApple", "InthCore"],
            path: "packages/swift/Tests/InthAppleTests"
        )
    )
}
if FileManager.default.fileExists(atPath: manifestDir.appendingPathComponent("packages/swift/Tests/InthConsentUITests").path) {
    targets.append(
        .testTarget(
            name: "InthConsentUITests",
            dependencies: ["InthConsentUI", "InthCore", "InthApple"],
            path: "packages/swift/Tests/InthConsentUITests"
        )
    )
}

let package = Package(
    name: "inth",
    platforms: [
        .iOS("16.4"),
        // Declared so `swift test` runs on macOS hosts; shipping support targets iOS 16.4+.
        .macOS(.v13),
    ],
    products: [
        .library(name: "InthCore", targets: ["InthCore"]),
        .library(name: "InthApple", targets: ["InthApple"]),
        .library(name: "InthConsentUI", targets: ["InthConsentUI"]),
    ],
    targets: targets
)
