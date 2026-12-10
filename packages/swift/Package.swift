// swift-tools-version:5.9
import Foundation
import PackageDescription

let manifestDir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()

var targets: [Target] = [
    .target(name: "InthCore", resources: [.copy("Resources/PrivacyInfo.xcprivacy")]),
    .target(name: "InthApple", dependencies: ["InthCore"]),
    .target(name: "InthConsentUI", dependencies: ["InthCore", "InthApple"]),
    .executableTarget(name: "InthCoreBench", dependencies: ["InthCore"]),
]

if FileManager.default.fileExists(atPath: manifestDir.appendingPathComponent("Tests/InthConsentUITests").path) {
    targets.append(.testTarget(name: "InthConsentUITests", dependencies: ["InthConsentUI", "InthCore", "InthApple"]))
}
if FileManager.default.fileExists(atPath: manifestDir.appendingPathComponent("Tests/InthAppleTests").path) {
    targets.append(.testTarget(name: "InthAppleTests", dependencies: ["InthApple", "InthCore"]))
}
if FileManager.default.fileExists(atPath: manifestDir.appendingPathComponent("Tests/InthCoreTests").path) {
    targets.append(.testTarget(name: "InthCoreTests", dependencies: ["InthCore"]))
}

// InthCore is the native consent kernel for mobile. It owns consent state and
// depends on nothing outside the OS: no UIKit, no AppKit, no React Native, no
// Expo. That keeps the same binary usable from an app extension, a Command Line
// Tools build, and a `swift test` run on macOS.
let package = Package(
    name: "InthCore",
    platforms: [
        .iOS("16.4"),
        // Declared so `swift test` runs on macOS hosts; shipping support targets iOS 16.4+.
        .macOS(.v13),
    ],
    products: [
        .library(name: "InthCore", targets: ["InthCore"]),
        .library(name: "InthApple", targets: ["InthApple"]),
        .library(name: "InthConsentUI", targets: ["InthConsentUI"]),
        .executable(name: "InthCoreBench", targets: ["InthCoreBench"]),
    ],
    targets: targets
)
